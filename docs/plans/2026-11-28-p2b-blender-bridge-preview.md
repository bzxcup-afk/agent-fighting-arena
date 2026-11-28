# P2b Blender 桥与预览 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> ## ⛔ 停止条件（执行方必须遵守）
>
> - **STOP-A（必停）**：Task 8 准备好验收工作区后**立即停止**，向用户汇报怎么启动。不要自己启动任何付费模型，不要替用户选模型。Task 9 只能在用户说"验收跑完了"之后执行。
> - **STOP-B**：装依赖失败（网络、版本冲突），或本机 Chrome 无法被 `playwright-core` 启动——停下汇报，不要换库、不要下载浏览器二进制。
> - 任何时候都**不要**：合并到 `main`、推送；修改 `packages/sim`、`packages/spec/src/schema.ts`、`packages/spec/src/balance.ts`、`REACTION_DELAY`；改任何目录权限（ACL）；提交 `docs/project-memory/` 下的文件（另一个会话的改动）。

**Goal:** 给 agent 加上"看得见"的能力：在常驻的后台 Blender 会话里执行 bpy 代码（全部留档）并截图（`blender_exec`、`blender_view`），以及用对战渲染器截取角色三视图和招式关键帧的判定叠加图（`arena_render_preview`）；再跑第二次模型验收。

**Architecture:** `agent-kit` 起一个常驻 Blender 子进程（每个 MCP 服务一个），双方用标准输入输出逐行传 JSON；Blender 端的 Python 服务器在与 `build.py` 相同的环境（`kit`、`bpy`、标准骨架）里执行代码、用 Workbench 渲染 PNG。预览走对战前端：`apps/arena` 新增 `?mode=preview` 页面，单独加载一个角色并按招式帧摆姿势、叠加判定；`agent-kit` 起一个静态服务器（构建好的 `apps/arena/dist` + 临时的 `/fighters/` 目录），用 `playwright-core` 驱动本机 Chrome 截图。工具返回的图片在 MCP 里作为 image 内容返回，在 CLI 里返回文件路径。

**Tech Stack:** TypeScript（tsx），Vitest 3，Blender 4.5 LTS（Python 3.11，Workbench 渲染），Babylon.js 8.56（已有），`playwright-core`（新依赖，只用本机 Chrome，不下载浏览器），`@modelcontextprotocol/sdk` 1.32（已有）。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§8.1 工具表：`blender_exec`、`blender_view`、`arena_render_preview`；§8.3 限额"预览 40 次"；§8.5"`blender_exec` 的完整记录作为溯源附件保存"；§10 P2b）；验收报告 `docs/agent/p2a-acceptance.md` 第 5 节 P2b 项。

## 范围裁定（写计划时定的）

- **限额**：`arena_render_preview` 每次调用计 1 次"预览"（spec 的 40 次）；`blender_view` 不计次数，只受墙钟约束——它只是建模时的自检截图，按次数卡会逼 agent 盲改。`blender_exec` 不计次数。三者在墙钟超时后都拒绝。
- **隔离**：`blender_exec` 能执行任意 Python，本期不做沙箱（断网 Docker 在 P2c）。本期只做"全部代码留档"和"单次调用超时"。
- **会话与正式构建分离**：会话里的状态不影响 `arena_build`。正式构建永远是干净 Blender 执行 `build.py`。`SKILL.md` 要写清楚：在会话里试出来的代码，最后必须写进 `build.py`。
- **验收报告里的其余 P2b 项**（更强的陪练 / 固定验收对手集、对练战报的文字摘要与"静默中立输入"计数）不在本期，记入第 9 节报告的建议。

## Global Constraints

- 分支：从 `main` 拉 `feat/p2b`。
- Blender 版本固定 **4.5 LTS**，用 `@arena/bake` 的 `findBlender()` 找（环境变量 `ARENA_BLENDER` 优先）。
- 面向 agent 和用户的文字一律简体中文；工具名、字段名、代码用英文。
- MCP 模式下 stdout 只能输出 JSON-RPC；Blender 子进程的输出不能漏到 MCP 服务的 stdout。
- 需要 Blender 或 Chrome 的测试放在 `packages/*/test/integration/`，只由 `pnpm test:blender` 运行；`pnpm test` 不依赖它们。
- 编辑已有文件时保留原换行符（Windows 上用 Python 写文件必须 `newline=''`）；新文件用 LF。
- 限额初值不变：对练 50、预览 40、构建 30、墙钟 3 小时。

## Review Focus

1. **Blender 进程挂死或崩溃**：`blender_exec` 里写了死循环或让 Blender 崩溃的代码，工具要在超时后结束进程、返回清楚的错误，下一次调用自动重启一个新会话（状态清空，并在结果里说明）。Task 1 用假服务器测试超时与崩溃。
2. **Blender 的杂项输出混进协议**：Blender 启动时会往 stdout 打印版本信息、警告，用户代码也会 `print`。只有带 `ARENA_RPC ` 前缀的行是协议；用户代码的输出要作为结果里的 `stdout` 返回，而不是破坏协议。Task 1 测试。
3. **留档不完整**：失败、超时、被拒绝（墙钟）的 `blender_exec` 调用，也要把完整代码写进 `.arena/blender.jsonl`。Task 2 测试。
4. **预览时角色产物过期或不存在**：`arena_render_preview` 在没有构建产物、或产物过期时，要明确拒绝（`not_built`），不扣预览次数；`apps/arena/dist` 不存在时返回 `env` 错误并提示构建命令，也不扣次数。Task 5 测试。
5. **静态服务器路径穿越**：预览服务器只能读 `dist/` 和临时 `fighters/` 目录，`/../`、`%2e%2e` 之类的请求要返回 404。Task 4 测试。

---

## 文件结构

```
packages/agent-kit/
  blender/session_server.py        # 新：Blender 端的逐行 JSON 服务器（Task 1）
  src/blender-session.ts           # 新：会话进程管理、请求/超时/重启（Task 1）
  src/blender-tools.ts             # 新：blender_exec、blender_view 的实现与留档（Task 2）
  src/preview-server.ts            # 新：静态服务器 + 临时 fighters 目录（Task 4）
  src/preview.ts                   # 新：arena_render_preview（playwright 截图）（Task 5）
  src/tools.ts / src/mcp.ts        # 改：注册三个工具；图片作为 MCP image 返回（Task 6）
  SKILL.md / README.md             # 改（Task 6）
  test/fake-blender.mjs            # 新：测试用假 Blender 服务器（Task 1）
  test/blender-session.test.ts  test/blender-tools.test.ts  test/preview-server.test.ts  test/preview.test.ts
  test/integration/blender-session.test.ts  test/integration/preview.test.ts
apps/arena/
  src/preview-mode.ts              # 新：?mode=preview 页面（Task 3）
  src/overlay.ts                   # 新：从帧表算叠加圆（纯函数，Task 3）
  src/main.ts                      # 改：分发 preview 模式（Task 3）
  test/overlay.test.ts             # 新（Task 3）
packages/harness/src/cli.ts        # 改：fight verify --fighter-dir（Task 7）
```

---

### Task 1: Blender 会话进程

**Files:**
- Create: `packages/agent-kit/blender/session_server.py`、`packages/agent-kit/src/blender-session.ts`、`packages/agent-kit/test/fake-blender.mjs`、`packages/agent-kit/test/blender-session.test.ts`、`packages/agent-kit/test/integration/blender-session.test.ts`

**Interfaces:**
- Produces:
  - `interface SpawnSpec { command: string; args: string[] }`
  - `interface RpcResult { ok: boolean; stdout: string; error: string | null; data?: Record<string, unknown> }`
  - `class BlenderSession { constructor(spawn: SpawnSpec, o?: { timeoutMs?: number; startTimeoutMs?: number }); request(op: 'exec' | 'reset' | 'load' | 'render', params: Record<string, unknown>): Promise<RpcResult & { restarted: boolean }>; close(): void; readonly alive: boolean }`
  - `blenderSpawn(): SpawnSpec | null`——用 `findBlender()`，参数 `['-b', '--factory-startup', '--python', SERVER_PY, '--', KIT_DIR]`；找不到 Blender 返回 `null`
  - 协议：请求一行 JSON `{"id": n, "op": "...", ...params}` 写入子进程 stdin；响应是子进程 stdout 里以 `ARENA_RPC ` 开头的一行，后面跟 JSON `{"id": n, "ok": bool, "stdout": str, "error": str|null, "data"?: {...}}`；服务器启动完毕先发一行 `ARENA_RPC {"id": 0, "ok": true, "ready": true}`。

- [ ] **Step 1: 写假服务器与失败测试**

`test/fake-blender.mjs`（用 node 模拟协议，单元测试不需要 Blender）：

```js
// 测试用假 Blender：先打印杂项输出，再按协议应答。op=exec 的 code 是 JS 字符串：
//   'print:<文本>' → stdout 返回文本；'throw:<消息>' → error；'hang' → 永不应答；'crash' → 进程退出；'noise' → 先打印无前缀的杂项行再应答
import { createInterface } from 'node:readline';
const send = o => process.stdout.write('ARENA_RPC ' + JSON.stringify(o) + '\n');
process.stdout.write('Blender 4.5.10 (fake)\nsome warning line\n');
send({ id: 0, ok: true, ready: true });
let state = 0;
createInterface({ input: process.stdin }).on('line', line => {
  const r = JSON.parse(line);
  if (r.op === 'reset' || r.op === 'load') { state = 0; return send({ id: r.id, ok: true, stdout: '', error: null }); }
  if (r.op === 'render') return send({ id: r.id, ok: true, stdout: '', error: null, data: { path: r.path } });
  const code = String(r.code);
  if (code === 'hang') return;
  if (code === 'crash') process.exit(3);
  if (code === 'noise') process.stdout.write('stray line without prefix\n');
  if (code === 'inc') { state++; return send({ id: r.id, ok: true, stdout: String(state), error: null }); }
  if (code.startsWith('throw:')) return send({ id: r.id, ok: false, stdout: '', error: code.slice(6) });
  send({ id: r.id, ok: true, stdout: code.startsWith('print:') ? code.slice(6) : '', error: null });
});
```

`test/blender-session.test.ts`：

```ts
import { describe, it, expect, afterEach } from 'vitest';
import { resolve } from 'node:path';
import { BlenderSession } from '../src/blender-session';

const FAKE = { command: process.execPath, args: [resolve(import.meta.dirname, 'fake-blender.mjs')] };
let s: BlenderSession | null = null;
afterEach(() => { s?.close(); s = null; });

describe('BlenderSession（假服务器）', () => {
  it('忽略启动杂项输出，按 id 配对响应，返回用户输出', async () => {
    s = new BlenderSession(FAKE);
    expect(await s.request('exec', { code: 'print:hello' })).toMatchObject({ ok: true, stdout: 'hello', error: null, restarted: false });
  });
  it('无前缀的杂项行不破坏协议', async () => {
    s = new BlenderSession(FAKE);
    expect(await s.request('exec', { code: 'noise' })).toMatchObject({ ok: true });
  });
  it('状态在调用之间保留；reset 清空', async () => {
    s = new BlenderSession(FAKE);
    await s.request('exec', { code: 'inc' });
    expect((await s.request('exec', { code: 'inc' })).stdout).toBe('2');
    await s.request('reset', {});
    expect((await s.request('exec', { code: 'inc' })).stdout).toBe('1');
  });
  it('用户代码报错：ok=false 带错误信息，会话仍可用', async () => {
    s = new BlenderSession(FAKE);
    expect(await s.request('exec', { code: 'throw:NameError: x' })).toMatchObject({ ok: false, error: 'NameError: x' });
    expect((await s.request('exec', { code: 'print:ok' })).ok).toBe(true);
  });
  it('超时：结束进程并报错；下一次调用自动重启，标明 restarted', async () => {
    s = new BlenderSession(FAKE, { timeoutMs: 300 });
    await s.request('exec', { code: 'inc' });
    const r = await s.request('exec', { code: 'hang' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/超时/);
    expect(s.alive).toBe(false);
    const n = await s.request('exec', { code: 'inc' });
    expect(n).toMatchObject({ ok: true, stdout: '1', restarted: true });
  });
  it('进程崩溃：当前请求报错；下一次调用自动重启', async () => {
    s = new BlenderSession(FAKE);
    const r = await s.request('exec', { code: 'crash' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/退出|崩溃/);
    expect((await s.request('exec', { code: 'print:back' }))).toMatchObject({ ok: true, stdout: 'back', restarted: true });
  });
  it('并发请求按顺序执行（Blender 单线程）', async () => {
    s = new BlenderSession(FAKE);
    const rs = await Promise.all([1, 2, 3].map(() => s!.request('exec', { code: 'inc' })));
    expect(rs.map(r => r.stdout)).toEqual(['1', '2', '3']);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/agent-kit/test/blender-session.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现**

`blender/session_server.py`（LF）：

```python
"""agent-kit 的 Blender 会话服务器：逐行读取 JSON 请求，在与 build.py 相同的环境里执行，输出 ARENA_RPC 行。

用法：blender -b --factory-startup --python session_server.py -- <arena_kit 所在目录>
"""
import contextlib
import io
import json
import math
import os
import runpy
import sys
import traceback

KIT_DIR = sys.argv[sys.argv.index('--') + 1]
sys.path.insert(0, KIT_DIR)

import bpy  # noqa: E402
import arena_kit as kit  # noqa: E402

OUT = sys.__stdout__
G = {}


def send(obj):
    OUT.write('ARENA_RPC ' + json.dumps(obj, ensure_ascii=False) + '\n')
    OUT.flush()


def fresh():
    kit.reset()
    kit.new_fighter()
    G.clear()
    G.update({'kit': kit, 'bpy': bpy, '__name__': '__arena_session__'})


def run(fn):
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(buf):
            data = fn()
        return {'ok': True, 'stdout': buf.getvalue()[-20000:], 'error': None, **({'data': data} if data else {})}
    except BaseException:  # noqa: BLE001 —— 用户代码的任何异常都要返回，不能让服务器退出
        return {'ok': False, 'stdout': buf.getvalue()[-20000:], 'error': traceback.format_exc()[-8000:]}


VIEWS = {  # 机位：相机位置（米），都看向骨架中心 (0, 0, 0.95)
    'front': (4.0, 0.0, 1.2), 'side': (0.0, -4.0, 1.2), 'back': (-4.0, 0.0, 1.2), 'three_quarter': (3.0, -3.0, 1.6),
}


def render(path, view='three_quarter', action=None, frame=1, size=640):
    scene = bpy.context.scene
    arm = kit.armature()
    if action:
        act = bpy.data.actions.get(action)
        if act is None:
            raise ValueError('没有动作 %s；现有动作：%s' % (action, ', '.join(a.name for a in bpy.data.actions)))
        arm.animation_data_create()
        arm.animation_data.action = act
    scene.frame_set(int(frame))
    cam = bpy.data.objects.get('__arena_view_cam')
    if cam is None:
        cam = bpy.data.objects.new('__arena_view_cam', bpy.data.cameras.new('__arena_view_cam'))
        scene.collection.objects.link(cam)
    if view not in VIEWS:
        raise ValueError('机位只能是：' + ', '.join(VIEWS))
    x, y, z = VIEWS[view]
    cam.location = (x, y, z)
    tx, ty, tz = 0.0, 0.0, 0.95
    dx, dy, dz = tx - x, ty - y, tz - z
    cam.rotation_euler = (math.atan2(math.hypot(dx, dy), -dz), 0.0, math.atan2(dy, dx) + math.pi / 2)
    cam.data.lens = 50
    scene.camera = cam
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.render.resolution_x = scene.render.resolution_y = int(size)
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return {'path': path}


def main():
    if tuple(bpy.app.version[:2]) != (4, 5):
        send({'id': 0, 'ok': False, 'error': '需要 Blender 4.5 LTS，当前为 ' + bpy.app.version_string})
        return
    fresh()
    send({'id': 0, 'ok': True, 'ready': True})
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req = json.loads(line)
        op = req.get('op')
        if op == 'exec':
            res = run(lambda: exec(compile(req['code'], '<blender_exec>', 'exec'), G))
        elif op == 'reset':
            res = run(fresh)
        elif op == 'load':
            res = run(lambda: (fresh(), runpy.run_path(os.path.join(req['dir'], 'build.py'), init_globals={'kit': kit}, run_name='__arena_build__'), None)[-1])
        elif op == 'render':
            res = run(lambda: render(req['path'], req.get('view', 'three_quarter'), req.get('action'), req.get('frame', 1), req.get('size', 640)))
        else:
            res = {'ok': False, 'stdout': '', 'error': '未知操作 %s' % op}
        send({'id': req['id'], **res})


main()
```

（`exec` 后 `run` 返回 `None`，所以 `data` 不出现；`load` 在 `fresh()` 后执行 `build.py`。相机朝向公式如果渲染出来方向不对，以集成测试的截图为准调整，记 Ruling。）

`src/blender-session.ts`：

```ts
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { findBlender, formatExit, KIT_DIR } from '@arena/bake/blender';

export interface SpawnSpec { command: string; args: string[] }
export interface RpcResult { ok: boolean; stdout: string; error: string | null; data?: Record<string, unknown> }
type Op = 'exec' | 'reset' | 'load' | 'render';

export const SERVER_PY = resolve(import.meta.dirname, '../blender/session_server.py');

export function blenderSpawn(): SpawnSpec | null {
  const bin = findBlender();
  return bin ? { command: bin, args: ['-b', '--factory-startup', '--python', SERVER_PY, '--', KIT_DIR] } : null;
}

const PREFIX = 'ARENA_RPC ';

export class BlenderSession {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready: Promise<void> | null = null;
  private pending = new Map<number, (r: RpcResult) => void>();
  private nextId = 1;
  private queue: Promise<unknown> = Promise.resolve();
  private everStarted = false;
  private lastExit = '';

  constructor(private readonly spec: SpawnSpec, private readonly o: { timeoutMs?: number; startTimeoutMs?: number } = {}) {}

  get alive(): boolean { return this.proc !== null; }

  private start(): Promise<void> {
    const p = spawn(this.spec.command, this.spec.args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.proc = p;
    this.everStarted = true;
    let stderrTail = '';
    p.stderr.on('data', d => { stderrTail = (stderrTail + d).slice(-4000); });
    const ready = new Promise<void>((ok, fail) => {
      const t = setTimeout(() => { this.kill(); fail(new Error('Blender 会话启动超时')); }, this.o.startTimeoutMs ?? 120_000);
      createInterface({ input: p.stdout }).on('line', line => {
        if (!line.startsWith(PREFIX)) return; // Blender 的杂项输出
        const msg = JSON.parse(line.slice(PREFIX.length)) as RpcResult & { id: number; ready?: boolean };
        if (msg.id === 0) { clearTimeout(t); return msg.ok ? ok() : fail(new Error(msg.error ?? 'Blender 会话启动失败')); }
        this.pending.get(msg.id)?.({ ok: msg.ok, stdout: msg.stdout ?? '', error: msg.error ?? null, ...(msg.data ? { data: msg.data } : {}) });
        this.pending.delete(msg.id);
      });
      p.on('exit', (code, sig) => {
        clearTimeout(t);
        this.lastExit = `Blender 会话进程退出（退出码 ${code === null ? '—' : formatExit(code)}${sig ? `，信号 ${sig}` : ''}）${stderrTail ? '：' + stderrTail.slice(-500) : ''}`;
        this.proc = null;
        this.ready = null;
        for (const [, done] of this.pending) done({ ok: false, stdout: '', error: this.lastExit });
        this.pending.clear();
        fail(new Error(this.lastExit));
      });
    });
    ready.catch(() => undefined);
    return ready;
  }

  private kill(): void { this.proc?.kill(); this.proc = null; this.ready = null; }

  close(): void { this.kill(); }

  /** 请求按顺序执行（Blender 单线程）；进程不在就先（重新）启动 */
  request(op: Op, params: Record<string, unknown>): Promise<RpcResult & { restarted: boolean }> {
    const run = async () => {
      let restarted = false;
      if (!this.proc) { restarted = this.everStarted; this.ready = this.start(); }
      try { await this.ready; } catch (e) { return { ok: false, stdout: '', error: (e as Error).message, restarted }; }
      const id = this.nextId++;
      const res = await new Promise<RpcResult>(done => {
        const t = setTimeout(() => {
          this.pending.delete(id);
          this.kill();
          done({ ok: false, stdout: '', error: `执行超时（${Math.round((this.o.timeoutMs ?? 120_000) / 1000)} 秒），会话已结束；下次调用会重新启动一个空白会话` });
        }, this.o.timeoutMs ?? 120_000);
        this.pending.set(id, r => { clearTimeout(t); done(r); });
        this.proc!.stdin.write(JSON.stringify({ id, op, ...params }) + '\n');
      });
      return { ...res, restarted };
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }
}
```

（`@arena/bake` 的包入口没有再导出 `./blender` 的 `findBlender`、`KIT_DIR` 和 `formatExit`，需在 `packages/bake/package.json` 的 `exports` 加 `"./blender": "./src/blender.ts"` 并从 `@arena/bake/blender` 导入，退出信息用 `formatExit(code)` 格式化 Windows NTSTATUS 退出码。崩溃测试中，若 `exit` 早于请求写入，`request` 里会走"进程不在 → 重启"的路径；测试只要求"当前请求报错、下一次重启"。）

`test/integration/blender-session.test.ts`（真实 Blender）：

```ts
import { describe, it, expect, afterAll } from 'vitest';
import { existsSync, mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BlenderSession, blenderSpawn } from '../../src/blender-session';

const spec = blenderSpawn();
const s = spec ? new BlenderSession(spec) : null;
afterAll(() => s?.close());

describe.skipIf(!spec)('BlenderSession（真实 Blender 4.5）', () => {
  it('环境与 build.py 一致：kit、bpy、标准骨架都在', async () => {
    const r = await s!.request('exec', { code: "print(len(kit.armature().data.bones), bpy.app.version[:2])" });
    expect(r.error).toBeNull();
    expect(r.stdout.trim()).toBe('26 (4, 5)');
  });
  it('用户代码报错返回 Python 回溯，会话仍可用', async () => {
    const r = await s!.request('exec', { code: 'undefined_name' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/NameError/);
    expect((await s!.request('exec', { code: 'print(1)' })).ok).toBe(true);
  });
  it('跨调用保留状态；reset 后标准骨架还在、自定义物体消失', async () => {
    await s!.request('exec', { code: "kit.add_part('head', 'sphere', (0.1, 0.1, 0.1)); x = 7" });
    expect((await s!.request('exec', { code: 'print(x)' })).stdout.trim()).toBe('7');
    await s!.request('reset', {});
    const r = await s!.request('exec', { code: "print('x' in dir(), len(kit.armature().data.bones))" });
    expect(r.stdout.trim()).toBe('False 26');
  });
  it('load 执行示例角色的 build.py', async () => {
    const r = await s!.request('load', { dir: join(import.meta.dirname, '../../../../fighters/paper-crane') });
    expect(r.error).toBeNull();
    expect((await s!.request('exec', { code: "print('move_5L' in bpy.data.actions)" })).stdout.trim()).toBe('True');
  });
  it('render 写出 PNG（四个机位）', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bview-'));
    for (const view of ['front', 'side', 'back', 'three_quarter']) {
      const p = join(dir, `${view}.png`);
      const r = await s!.request('render', { path: p, view, action: 'move_5L', frame: 12, size: 256 });
      expect(r.error, view).toBeNull();
      expect(existsSync(p) && statSync(p).size > 1000, view).toBe(true);
    }
  });
}, 600_000);
```

- [ ] **Step 4: 运行，确认通过；提交**

Run: `pnpm vitest run packages/agent-kit/test/blender-session.test.ts && pnpm vitest run -c vitest.blender.config.ts packages/agent-kit/test/integration/blender-session.test.ts && pnpm typecheck`
Expected: PASS。打开一张 `three_quarter.png` 看一眼（用 Read 工具读图）：角色应居中、正立、能看清 5L 的出拳姿势；不对就调相机公式，记 Ruling。

```bash
git add packages/agent-kit packages/bake/package.json
git commit -m "feat(agent-kit): persistent Blender session — line-JSON RPC, kit environment like build.py, timeout/crash restart, Workbench render

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: `blender_exec`、`blender_view`（含留档）

**Files:**
- Create: `packages/agent-kit/src/blender-tools.ts`、`packages/agent-kit/test/blender-tools.test.ts`

**Interfaces:**
- Consumes: `BlenderSession`、`RpcResult`（Task 1）；`Workspace`（`status()`、`fighterDir`、`root`）
- Produces:
  - `interface BlenderCtx { ws: Workspace; session: () => BlenderSession }`（惰性创建，同一个 MCP 服务共用一个会话）
  - `blenderExec(c: BlenderCtx, a: { code: string; reset?: boolean; load?: string }): Promise<{ ok: boolean; stdout: string; error: string | null; restarted: boolean }>`
  - `blenderView(c: BlenderCtx, a: { view?: 'front' | 'side' | 'back' | 'three_quarter'; action?: string; frame?: number }): Promise<{ ok: boolean; error: string | null; images: string[]; restarted: boolean }>`——图片写到 `<ws>/views/view-<NNN>-<view>.png`，`images` 是绝对路径
  - 留档：每次 `blenderExec` 往 `<ws>/.arena/blender.jsonl` 追加 `{ t, code, reset, load, ok, error, stdout, restarted }`，**不截断 `code`**；墙钟超时被拒绝时也写一行（`ok: false, error: 墙钟…`）。

- [ ] **Step 1: 写失败测试**

`test/blender-tools.test.ts`（用假服务器）：

```ts
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { BlenderSession } from '../src/blender-session';
import { blenderExec, blenderView, type BlenderCtx } from '../src/blender-tools';
import { Workspace } from '../src/workspace';
import { tmpWs, writeBuilt } from './fixtures';

const FAKE = { command: process.execPath, args: [resolve(import.meta.dirname, 'fake-blender.mjs')] };
let sess: BlenderSession | null = null;
afterEach(() => { sess?.close(); sess = null; });
const ctx = (ws: Workspace, timeoutMs?: number): BlenderCtx => ({ ws, session: () => (sess ??= new BlenderSession(FAKE, { timeoutMs })) });
const log = (ws: Workspace) => readFileSync(join(ws.root, '.arena', 'blender.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));

describe('blender_exec', () => {
  it('执行并完整留档（代码不截断）', async () => {
    const { ws } = tmpWs();
    const code = 'print:' + 'x'.repeat(5000);
    const r = await blenderExec(ctx(ws), { code });
    expect(r.ok).toBe(true);
    expect(log(ws)[0]).toMatchObject({ code, ok: true });
  });
  it('失败与超时也留档', async () => {
    const { ws } = tmpWs();
    await blenderExec(ctx(ws, 300), { code: 'throw:boom' });
    await blenderExec(ctx(ws, 300), { code: 'hang' });
    expect(log(ws).map(l => [l.code, l.ok])).toEqual([['throw:boom', false], ['hang', false]]);
  });
  it('墙钟超时：拒绝执行，但仍留档', async () => {
    const { ws } = tmpWs({ now: 0, limits: { wallMs: 10 } });
    const late = Workspace.open(ws.root, () => 1000);
    await expect(blenderExec(ctx(late), { code: 'print:x' })).rejects.toMatchObject({ code: 'quota' });
    expect(log(late)[0]).toMatchObject({ code: 'print:x', ok: false });
  });
  it('load 的角色不存在：not_found', async () => {
    const { ws } = tmpWs();
    await expect(blenderExec(ctx(ws), { code: '', load: 'ghost' })).rejects.toMatchObject({ code: 'not_found' });
  });
  it('reset / load 先执行再跑代码', async () => {
    const { ws } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    await blenderExec(ctx(ws), { code: 'inc' });
    expect((await blenderExec(ctx(ws), { code: 'inc', reset: true })).stdout).toBe('1');
    expect((await blenderExec(ctx(ws), { code: 'inc', load: 'aa' })).stdout).toBe('1');
  });
});

describe('blender_view', () => {
  it('返回写到 views/ 下的图片路径，编号递增', async () => {
    const { ws } = tmpWs();
    const a = await blenderView(ctx(ws), { view: 'front' });
    const b = await blenderView(ctx(ws), {});
    expect(a.images[0]).toBe(join(ws.root, 'views', 'view-001-front.png'));
    expect(b.images[0]).toBe(join(ws.root, 'views', 'view-002-three_quarter.png'));
  });
  it('机位不合法：bad_input', async () => {
    const { ws } = tmpWs();
    await expect(blenderView(ctx(ws), { view: 'top' as never })).rejects.toMatchObject({ code: 'bad_input' });
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/agent-kit/test/blender-tools.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现**

`src/blender-tools.ts`：

```ts
import { appendFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { BlenderSession } from './blender-session';
import { KitError } from './errors';
import type { Workspace } from './workspace';

export interface BlenderCtx { ws: Workspace; session: () => BlenderSession }
export const VIEWS = ['front', 'side', 'back', 'three_quarter'] as const;
type View = (typeof VIEWS)[number];

function record(ws: Workspace, e: Record<string, unknown>): void {
  appendFileSync(join(ws.root, '.arena', 'blender.jsonl'), JSON.stringify({ t: Date.now(), ...e }) + '\n');
}
function wallClock(ws: Workspace): string | null {
  return ws.status().remainingMs <= 0 ? '已超过墙钟时间' : null;
}

export async function blenderExec(c: BlenderCtx, a: { code: string; reset?: boolean; load?: string }) {
  const entry = { code: a.code, reset: !!a.reset, load: a.load ?? null };
  const late = wallClock(c.ws);
  if (late) { record(c.ws, { ...entry, ok: false, error: late }); throw new KitError('quota', late); }
  const loadDir = a.load !== undefined ? c.ws.fighterDir(a.load, { mustExist: true }) : null;
  const s = c.session();
  let restarted = false;
  if (loadDir) {
    const r = await s.request('load', { dir: loadDir });
    restarted ||= r.restarted;
    if (!r.ok) { record(c.ws, { ...entry, ok: false, error: r.error, stdout: r.stdout, restarted }); return { ok: false, stdout: r.stdout, error: `执行 build.py 出错：${r.error}`, restarted }; }
  } else if (a.reset) {
    restarted ||= (await s.request('reset', {})).restarted;
  }
  const r = await s.request('exec', { code: a.code });
  restarted ||= r.restarted;
  record(c.ws, { ...entry, ok: r.ok, error: r.error, stdout: r.stdout, restarted });
  return { ok: r.ok, stdout: r.stdout, error: r.error, restarted };
}

export async function blenderView(c: BlenderCtx, a: { view?: View; action?: string; frame?: number }) {
  const view = a.view ?? 'three_quarter';
  if (!VIEWS.includes(view)) throw new KitError('bad_input', `机位只能是：${VIEWS.join('、')}`);
  const late = wallClock(c.ws);
  if (late) throw new KitError('quota', late);
  const dir = join(c.ws.root, 'views');
  mkdirSync(dir, { recursive: true });
  const n = (existsSync(dir) ? readdirSync(dir).filter(f => f.startsWith('view-')).length : 0) + 1;
  const path = join(dir, `view-${String(n).padStart(3, '0')}-${view}.png`);
  const r = await c.session().request('render', { path, view, action: a.action ?? null, frame: a.frame ?? 1, size: 640 });
  return { ok: r.ok, error: r.error, images: r.ok ? [path] : [], restarted: r.restarted };
}
```

（假服务器的 `render` 不写文件，所以测试只检查返回的路径，不检查文件存在；真实渲染在 Task 1 的集成测试里验证。）

- [ ] **Step 4: 运行，确认通过；提交**

Run: `pnpm vitest run packages/agent-kit/test && pnpm typecheck`
Expected: PASS。

```bash
git add packages/agent-kit
git commit -m "feat(agent-kit): blender_exec with full-code provenance log and blender_view snapshots

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: 前端预览页（`?mode=preview`）

**Files:**
- Create: `apps/arena/src/overlay.ts`、`apps/arena/src/preview-mode.ts`、`apps/arena/test/overlay.test.ts`
- Modify: `apps/arena/src/main.ts`

**Interfaces:**
- Consumes: `fighterIndex`、`loadFighter`（`apps/arena/src/load.ts`）；`loadFighterAsset`、`FighterView`（`@arena/render`）；帧表 `BakedMove`（`@arena/spec`：`startup`、`active`、`recovery`、`hit[k]`、`hurtExt[f]`，圆为 `{x, y, r}`，单位 u）。
- Produces:
  - `interface OverlayCircle { kind: 'hit' | 'hurtExt'; x: number; y: number; r: number }`
  - `overlayAt(b: BakedMove, mf: number): OverlayCircle[]`——招式帧号 `mf`（从 1 开始）：`hurtExt[mf - 1]` 全部；若 `startup < mf ≤ startup + active`，再加 `hit[mf - startup - 1]`
  - `keyFrames(b: BakedMove): number[]`——`[startup, startup + 1, startup + active, startup + active + ceil(recovery / 2)]` 去重、限制在 `1..total`
  - 页面：`?mode=preview&p1=<id>&view=front|side|back&move=<槽位>&frame=<mf>&hitbox=1`。`view` 只在不给 `move` 时生效（三视图，`idle` 第 0 帧）；给了 `move` 时用侧视（模拟平面）。渲染完成后设置 `document.body.dataset.ready = '1'`；出错时设置 `document.body.dataset.error = <消息>`。

- [ ] **Step 1: 写失败测试**

`apps/arena/test/overlay.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { makeTestPack } from '@arena/spec/testing';
import { keyFrames, overlayAt } from '../src/overlay';

const b = makeTestPack().frames.moves['5L']!;

describe('预览叠加圆', () => {
  it('前摇最后一帧只有受击延伸；第一个生效帧有攻击圆', () => {
    expect(overlayAt(b, b.startup).every(c => c.kind === 'hurtExt')).toBe(true);
    const a = overlayAt(b, b.startup + 1);
    expect(a.filter(c => c.kind === 'hit')).toEqual(b.hit[0]!.map(c => ({ kind: 'hit', ...c })));
  });
  it('收招段没有攻击圆', () => {
    expect(overlayAt(b, b.startup + b.active + 1).some(c => c.kind === 'hit')).toBe(false);
  });
  it('关键帧：前摇末、生效首、生效末、收招中段，且在范围内', () => {
    const total = b.startup + b.active + b.recovery;
    const k = keyFrames(b);
    expect(k[0]).toBe(b.startup);
    expect(k[1]).toBe(b.startup + 1);
    expect(k.every(f => f >= 1 && f <= total)).toBe(true);
    expect(new Set(k).size).toBe(k.length);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run apps/arena/test/overlay.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现**

`apps/arena/src/overlay.ts`：

```ts
import type { BakedMove } from '@arena/spec';

export interface OverlayCircle { kind: 'hit' | 'hurtExt'; x: number; y: number; r: number }

/** 招式帧号 mf（从 1 开始）时要画的圆：受击延伸 + 生效段的攻击圆（单位 u，相对角色原点、朝右） */
export function overlayAt(b: BakedMove, mf: number): OverlayCircle[] {
  const out: OverlayCircle[] = (b.hurtExt[mf - 1] ?? []).map(c => ({ kind: 'hurtExt', ...c }));
  if (mf > b.startup && mf <= b.startup + b.active) out.push(...(b.hit[mf - b.startup - 1] ?? []).map(c => ({ kind: 'hit' as const, ...c })));
  return out;
}

/** 预览用的关键帧：前摇末、生效首、生效末、收招中段 */
export function keyFrames(b: BakedMove): number[] {
  const total = b.startup + b.active + b.recovery;
  const ks = [b.startup, b.startup + 1, b.startup + b.active, b.startup + b.active + Math.ceil(b.recovery / 2)];
  return [...new Set(ks.map(k => Math.min(Math.max(k, 1), total)))];
}
```

`apps/arena/src/preview-mode.ts`：用 Babylon 建一个场景（参考 `packages/render/src/stage.ts` 与 `arena-renderer.ts` 的引擎、灯光、地面写法，复用其中导出的函数，不要复制大段代码）：
1. 读 `p1`、`view`、`move`、`frame`、`hitbox` 参数；`fighterIndex()` 找到条目，`loadFighter()` 取 `def` 和 `glbUrl`；拿到原始帧表：`fetch('/fighters/<id>/frames.json')`。
2. `loadFighterAsset(scene, glbUrl)` → `new FighterView(scene, asset, 'p1_')`，`place(0, 0, 1)`。
3. 不给 `move`：`view.show({ group: 'idle', frame: 0 })`；相机按 `view` 放在角色前方 / 侧面 / 后方（米：在 Babylon 坐标里 `place(0, 0, 1)` 时角色朝 `+X`、对战镜头在 `+Z`，所以 front `(4, 1.0, 0)`、side `(0, 1.0, 4)`、back `(-4, 1.0, 0)`，均看向 `(0, 1.0, 0)`）。
4. 给了 `move`：`view.show({ group: 'move_' + move, frame: frame - 1 })`（与 `anim-map.ts` 的 `mf - 1` 一致），相机用侧视 `(0, 1.0, 4)`；`hitbox=1` 时用 `overlayAt(frames.moves[move], frame)` 画圆：用 `MeshBuilder.CreateLines` 画圆周（与 `debug-view.ts` 的画法与颜色对齐：攻击圆红色 `(1, 0.2, 0.2, 1)`、受击延伸青色 `(0.2, 0.9, 1, 1)`），坐标除以 1000 换成米，z 放在角色前方 0.3–0.5 m（`renderingGroupId = 1`）。
5. 渲染两帧后设置 `document.body.dataset.ready = '1'`；任何异常 `document.body.dataset.error = message`。
6. 页面左上角用小字写 `<id> · <move 或 view> · 第 <frame> 帧`（截图里能看出是哪一张）。

`apps/arena/src/main.ts`：在 `if (mode === 'replay') …` 之后加 `if (mode === 'preview') return startPreview(q, index);`，错误提示里的可用模式加上 `preview`。预览模式不挂菜单：把 `mountMenu(index, q)` 移到模式判断之后、只在非 preview 时调用。

- [ ] **Step 4: 运行，确认通过；手动看一眼**

Run: `pnpm vitest run apps/arena/test && pnpm typecheck && pnpm --filter @arena/app build`
Expected: PASS。

手动：`pnpm arena:prepare`，用浏览器面板（`.claude/launch.json` 里的 `arena`）打开 `http://127.0.0.1:5190/?mode=preview&p1=paper-crane&view=front` 和 `…&move=5H&frame=<5H 的前摇+1>&hitbox=1`，截图确认角色正面朝向镜头、招式帧有红色攻击圆。不对就调相机，记 Ruling。

- [ ] **Step 5: 提交**

```bash
git add apps/arena
git commit -m "feat(app): preview mode — single fighter posed at a move frame with hit / hurt-extension overlay, three-view idle

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: 预览静态服务器

**Files:**
- Create: `packages/agent-kit/src/preview-server.ts`、`packages/agent-kit/test/preview-server.test.ts`

**Interfaces:**
- Produces:
  - `DIST_DIR = <repo>/apps/arena/dist`
  - `stageFighter(fighterDir: string, id: string): string`——建临时目录 `<tmp>/fighters/`，拷入 `<id>/{fighter.glb, frames.json, anim.json}`（来自 `out/`）和 `moves.json`、可选的 `brain.js`、`manifest.json`、`fx.json`，写 `index.json = [{ id, files }]`（格式同 `apps/arena/scripts/prepare.ts`），返回临时根目录
  - `startPreviewServer(o: { dist: string; stage: string }): Promise<{ url: string; close(): Promise<void> }>`——`127.0.0.1` 随机端口；`/fighters/...` 从 `stage` 读，其余从 `dist` 读，`/` 返回 `index.html`；按扩展名设 `Content-Type`（html、js、css、json、glb、wasm、png）；任何解析后落在根目录之外的路径返回 404

- [ ] **Step 1: 写失败测试**

`test/preview-server.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { request } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stageFighter, startPreviewServer } from '../src/preview-server';
import { tmpWs, writeBuilt } from './fixtures';

/** dist 放在一个父目录里，父目录下另有 secret.txt：穿越成功就能读到它 */
function fakeDist(): string {
  const parent = mkdtempSync(join(tmpdir(), 'distp-'));
  writeFileSync(join(parent, 'secret.txt'), 'no');
  const d = join(parent, 'dist');
  mkdirSync(join(d, 'assets'), { recursive: true });
  writeFileSync(join(d, 'index.html'), '<html>arena</html>');
  writeFileSync(join(d, 'assets', 'app.js'), 'console.log(1)');
  return d;
}
/** 发原始路径（fetch 会把 /../ 规范化掉，测不到穿越） */
const raw = (url: string, path: string) => new Promise<number>((ok, fail) => {
  const u = new URL(url);
  request({ host: u.hostname, port: u.port, path, method: 'GET' }, r => { r.resume(); ok(r.statusCode ?? 0); }).on('error', fail).end();
});
const built = (ws: ReturnType<typeof tmpWs>['ws'], o: { brain?: string } = {}) => {
  const dir = writeBuilt(ws.fighterDir('aa'), o);
  writeFileSync(join(dir, 'out', 'fighter.glb'), 'glb');
  writeFileSync(join(dir, 'out', 'anim.json'), '{}');
  return dir;
};

describe('预览静态服务器', () => {
  it('stageFighter 写出 index.json 和角色文件', () => {
    const { ws } = tmpWs();
    const st = stageFighter(built(ws, { brain: 'export function decide(){return{dir:5}}' }), 'aa');
    expect(JSON.parse(readFileSync(join(st, 'fighters', 'index.json'), 'utf8'))).toEqual([{ id: 'aa', files: ['brain.js'] }]);
    for (const f of ['fighter.glb', 'frames.json', 'anim.json', 'moves.json', 'brain.js']) expect(readFileSync(join(st, 'fighters', 'aa', f)).length).toBeGreaterThan(0);
  });
  it('提供 dist 与 fighters，类型正确；未知文件 404', async () => {
    const { ws } = tmpWs();
    const srv = await startPreviewServer({ dist: fakeDist(), stage: stageFighter(built(ws), 'aa') });
    try {
      const get = (p: string) => fetch(srv.url + p);
      expect(await (await get('/')).text()).toContain('arena');
      expect((await get('/assets/app.js')).headers.get('content-type')).toMatch(/javascript/);
      expect((await get('/fighters/index.json')).status).toBe(200);
      expect((await get('/fighters/aa/fighter.glb')).headers.get('content-type')).toMatch(/gltf-binary|octet-stream/);
      expect((await get('/nope.js')).status).toBe(404);
    } finally { await srv.close(); }
  });
  it('路径穿越一律 404', async () => {
    const { ws } = tmpWs();
    const srv = await startPreviewServer({ dist: fakeDist(), stage: stageFighter(built(ws), 'aa') });
    try {
      for (const bad of ['/../secret.txt', '/assets/../../secret.txt', '/%2e%2e/secret.txt', '/fighters/..%2f..%2fsecret.txt', '/fighters/%2e%2e/%2e%2e/secret.txt']) {
        expect(await raw(srv.url, bad), bad).toBe(404);
      }
    } finally { await srv.close(); }
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/agent-kit/test/preview-server.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现**

`src/preview-server.ts`：用 `node:http` 实现。路径处理：`decodeURIComponent` 后用 `path.posix.normalize`，拒绝含 `..` 段的路径；再用 `path.resolve(root, '.' + p)` 并检查结果以 `root + path.sep` 开头（或等于 root 下的 `index.html`）。`stageFighter` 用 `mkdtempSync(join(tmpdir(), 'arena-preview-'))`。`close()` 关闭服务器并删除临时目录（`rmSync(..., { recursive: true, force: true })`）。

- [ ] **Step 4: 运行，确认通过；提交**

Run: `pnpm vitest run packages/agent-kit/test && pnpm typecheck`
Expected: PASS。

```bash
git add packages/agent-kit
git commit -m "feat(agent-kit): preview static server serving the built arena app with a staged fighters directory

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: `arena_render_preview`（Chrome 截图）

**Files:**
- Create: `packages/agent-kit/src/preview.ts`、`packages/agent-kit/test/preview.test.ts`、`packages/agent-kit/test/integration/preview.test.ts`
- Modify: `packages/agent-kit/package.json`（依赖 `playwright-core`）

**Interfaces:**
- Consumes: `stageFighter`、`startPreviewServer`、`DIST_DIR`（Task 4）；`isFresh`（`check.ts`）；`Workspace.charge('preview', 1)` / `refund`
- Produces:
  - `type Shooter = (url: string, shots: { name: string; query: string }[], outDir: string) => Promise<string[]>`；`chromeShooter: Shooter`（`playwright-core`，`chromium.launch({ channel: 'chrome' })`，视口 640×640，每张等待 `body[data-ready="1"]` 或 `data-error`，超时 30 秒）
  - `planShots(id: string, frames: FramesFile, move?: string): { name: string; query: string }[]`——不给 `move`：三视图（`front`、`side`、`back`）+ 每个招式的第一个生效帧（带判定）；给了 `move`：该招式的 `keyFrames`（带判定）。名字如 `view-front`、`5H-f12`。
  - `renderPreview(ws: Workspace, id: string, o: { move?: string; dist?: string; shooter?: Shooter }): Promise<{ images: string[]; remainingPreviews: number }>`——图片写到 `<ws>/previews/<NNN>/`
  - 顺序：检查 `move` 是否在 `moves.json` 里（否则 `bad_input`）→ `isFresh`（否则 `not_built`）→ `dist/index.html` 存在（否则 `env`：`先运行 pnpm --filter @arena/app build`）→ `charge('preview', 1)` → 截图；截图过程抛错时 `refund` 并抛 `env`。

- [ ] **Step 1: 装依赖**

Run: `pnpm --filter @arena/agent-kit add playwright-core@~1.65.1`
Expected: 成功。失败 → **STOP-B**。**不要**运行 `playwright install`（只用本机 Chrome）。

- [ ] **Step 2: 写失败测试**

`test/preview.test.ts`（假截图器）：

```ts
import { describe, it, expect } from 'vitest';
import { mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeTestPack } from '@arena/spec/testing';
import { planShots, renderPreview, type Shooter } from '../src/preview';
import { tmpWs, writeBuilt } from './fixtures';

const dist = () => { const d = mkdtempSync(join(tmpdir(), 'dist-')); writeFileSync(join(d, 'index.html'), '<html></html>'); return d; };
const fake: Shooter = async (_u, shots, out) => shots.map(s => { const p = join(out, s.name + '.png'); writeFileSync(p, 'png'); return p; });
const built = (ws: ReturnType<typeof tmpWs>['ws']) => { const d = writeBuilt(ws.fighterDir('aa')); writeFileSync(join(d, 'out', 'fighter.glb'), 'g'); writeFileSync(join(d, 'out', 'anim.json'), '{}'); return d; };

describe('arena_render_preview', () => {
  it('不给招式：三视图 + 每个招式的第一个生效帧', () => {
    const f = makeTestPack().frames;
    const s = planShots('aa', f);
    expect(s.slice(0, 3).map(x => x.name)).toEqual(['view-front', 'view-side', 'view-back']);
    expect(s.length).toBe(3 + Object.keys(f.moves).length);
    expect(s[3]!.query).toMatch(/hitbox=1/);
  });
  it('给了招式：该招式的关键帧', () => {
    const f = makeTestPack().frames;
    const s = planShots('aa', f, '5L');
    expect(s.every(x => x.name.startsWith('5L-f'))).toBe(true);
    expect(s.length).toBeGreaterThanOrEqual(3);
  });
  it('成功：扣 1 次预览，图片在 previews/001/ 下', async () => {
    const { ws } = tmpWs();
    built(ws);
    const r = await renderPreview(ws, 'aa', { dist: dist(), shooter: fake });
    expect(r.remainingPreviews).toBe(39);
    expect(r.images[0]).toContain(join('previews', '001'));
  });
  it('招式不存在 / 未构建 / 过期 / dist 不存在：都拒绝且不扣次数', async () => {
    const { ws } = tmpWs();
    const d = built(ws);
    await expect(renderPreview(ws, 'aa', { move: '6SP_x', dist: dist(), shooter: fake })).rejects.toMatchObject({ code: 'bad_input' });
    await expect(renderPreview(ws, 'aa', { dist: join(tmpdir(), 'no-dist-here'), shooter: fake })).rejects.toMatchObject({ code: 'env' });
    const t = new Date(Date.now() + 60_000); utimesSync(join(d, 'moves.json'), t, t);
    await expect(renderPreview(ws, 'aa', { dist: dist(), shooter: fake })).rejects.toMatchObject({ code: 'not_built' });
    expect(ws.state().used.preview).toBe(0);
  });
  it('截图器抛错：退回次数，抛 env', async () => {
    const { ws } = tmpWs();
    built(ws);
    await expect(renderPreview(ws, 'aa', { dist: dist(), shooter: async () => { throw new Error('chrome 没起来'); } })).rejects.toMatchObject({ code: 'env' });
    expect(ws.state().used.preview).toBe(0);
  });
});
```

`test/integration/preview.test.ts`（真实 Chrome + 已构建的 `apps/arena/dist` + 仓库示例角色）：

```ts
import { describe, it, expect, beforeAll } from 'vitest';
import { cpSync, existsSync, mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { buildFighter } from '@arena/bake';
import { renderPreview, DIST_DIR } from '../../src';
import { initWorkspace } from '../../src/workspace';

const REPO = resolve(import.meta.dirname, '../../../..');

describe.skipIf(!existsSync(join(DIST_DIR, 'index.html')))('arena_render_preview（真实 Chrome）', () => {
  const ws = initWorkspace(join(mkdtempSync(join(tmpdir(), 'prev-')), 'ws'));
  beforeAll(async () => {
    const dst = join(ws.root, 'fighters', 'crane');
    const src = join(REPO, 'fighters/paper-crane');
    cpSync(src, dst, { recursive: true, filter: f => relative(src, f).split(sep)[0] !== 'out' });
    expect((await buildFighter(dst)).ok).toBe(true);
  }, 600_000);
  it('三视图 + 每招一张；5H 关键帧', async () => {
    const all = await renderPreview(ws, 'crane', {});
    expect(all.images.length).toBeGreaterThanOrEqual(3 + 7);
    for (const p of all.images) expect(statSync(p).size, p).toBeGreaterThan(5000);
    const mv = await renderPreview(ws, 'crane', { move: '5H' });
    expect(mv.images.length).toBeGreaterThanOrEqual(3);
  }, 600_000);
});
```

（`filter` 跳过源目录下的 `out/`：被拷的角色要在工作区里重新构建。）

- [ ] **Step 3: 运行，确认失败**

Run: `pnpm vitest run packages/agent-kit/test/preview.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 4: 实现**

`src/preview.ts`：按 Interfaces 的顺序实现。`chromeShooter`：

```ts
import { chromium } from 'playwright-core';
export const chromeShooter: Shooter = async (url, shots, outDir) => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 640 } });
    const out: string[] = [];
    for (const s of shots) {
      await page.goto(`${url}/?${s.query}`);
      await page.waitForFunction(() => document.body.dataset.ready === '1' || !!document.body.dataset.error, null, { timeout: 30_000 });
      const err = await page.evaluate(() => document.body.dataset.error);
      if (err) throw new Error(`预览页出错（${s.name}）：${err}`);
      const p = join(outDir, `${s.name}.png`);
      await page.screenshot({ path: p });
      out.push(p);
    }
    return out;
  } finally { await browser.close(); }
};
```

`planShots` 的 `query`：三视图 `mode=preview&p1=<id>&view=<v>`；招式 `mode=preview&p1=<id>&move=<槽位>&frame=<mf>&hitbox=1`。`renderPreview` 里 `stageFighter` → `startPreviewServer` → `shooter` → `finally` 关闭服务器，且若 `startPreviewServer` 抛错，`try/finally` 保底清理 `stageFighter` 建的临时目录。`<ws>/previews/` 下按已有目录数 + 1 编号。

`src/index.ts` 追加 `export * from './preview-server'; export * from './preview'; export * from './blender-session'; export * from './blender-tools';`

- [ ] **Step 5: 运行，确认通过**

Run: `pnpm vitest run packages/agent-kit/test && pnpm typecheck`
Expected: PASS。

Run: `pnpm --filter @arena/app build && pnpm vitest run -c vitest.blender.config.ts packages/agent-kit/test/integration/preview.test.ts`
Expected: PASS。Chrome 启动不了 → **STOP-B**。用 Read 工具看两张截图（一张三视图、一张 5H 生效帧）：角色可见、判定圆在拳头附近。不对就回 Task 3 调相机或坐标，记 Ruling。

- [ ] **Step 6: 提交**

```bash
git add packages/agent-kit pnpm-lock.yaml
git commit -m "feat(agent-kit): arena_render_preview — three-view and move key-frame screenshots with hitbox overlay via local Chrome

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: 注册工具、MCP 图片返回、文档

**Files:**
- Modify: `packages/agent-kit/src/tools.ts`、`packages/agent-kit/src/mcp.ts`、`packages/agent-kit/src/cli.ts`、`packages/agent-kit/src/acceptance.ts`、`packages/agent-kit/test/tools.test.ts`、`packages/agent-kit/test/mcp.test.ts`、`packages/agent-kit/test/skill.test.ts`、`packages/agent-kit/SKILL.md`、`packages/agent-kit/README.md`

**Interfaces:**
- Consumes: `blenderExec`、`blenderView`、`BlenderSession`、`blenderSpawn`（Task 1–2）；`renderPreview`、`chromeShooter`（Task 5）
- Produces:
  - `Ctx` 新增可选 `blender?: () => BlenderSession`（缺省：第一次调用时 `new BlenderSession(blenderSpawn())`，找不到 Blender 抛 `env`）和 `shooter?: Shooter`
  - `TOOLS` 追加（顺序固定在 `arena_status` 之前）：`blender_exec`（`code: string`，`reset?: boolean`，`load?: string`）、`blender_view`（`view?`、`action?`、`frame?`）、`arena_render_preview`（`id`、`move?`）
  - MCP：工具结果里有 `images: string[]` 时，除 JSON 文本外，最多附 8 张 `{ type: 'image', data: <base64>, mimeType: 'image/png' }`；CLI 只打印 JSON（含路径）
  - 服务退出时（stdin 关闭 / 进程收到 SIGTERM）关闭 Blender 会话

- [ ] **Step 1: 写失败测试**

`test/tools.test.ts`：工具名列表断言改为 `['arena_get_spec', 'arena_list_roster', 'arena_scaffold_fighter', 'arena_validate', 'arena_build', 'arena_spar', 'arena_submit', 'blender_exec', 'blender_view', 'arena_render_preview', 'arena_status']`；`ctx()` 里加 `blender: () => fakeSession`（用 `fake-blender.mjs` 的 `BlenderSession`，测试结束关闭）和 `shooter: fake`；追加：

```ts
  it('blender_exec 经工具表执行并留档到 blender.jsonl', async () => {
    const c = ctx();
    expect(await callTool(c, 'blender_exec', { code: 'print:hi' })).toMatchObject({ ok: true, stdout: 'hi' });
    expect(readFileSync(join(c.ws.root, '.arena', 'blender.jsonl'), 'utf8')).toContain('print:hi');
  });
```

`Ctx` 加可选字段 `dist?: string`（传给 `renderPreview`，测试用）。`test/mcp.test.ts` 追加（文件顶部补 `writeFileSync`、`mkdtempSync`、`tmpdir`、`join` 的导入和 `writeBuilt`）：

```ts
  it('带 images 的结果在 MCP 里附 PNG 图片内容', async () => {
    const t = tmpWs();
    const dir = writeBuilt(t.ws.fighterDir('aa'));
    writeFileSync(join(dir, 'out', 'fighter.glb'), 'g');
    writeFileSync(join(dir, 'out', 'anim.json'), '{}');
    const dist = mkdtempSync(join(tmpdir(), 'dist-'));
    writeFileSync(join(dist, 'index.html'), '<html></html>');
    const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const shooter = async (_u: string, shots: { name: string }[], out: string) => shots.map(s => { const p = join(out, s.name + '.png'); writeFileSync(p, PNG); return p; });
    const server = createServer({ ws: t.ws, repoRoot: REPO, fightersRoot: t.fightersRoot, builder: fakeBuilder, shooter, dist });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    const r = await client.callTool({ name: 'arena_render_preview', arguments: { id: 'aa', move: '5L' } });
    expect(r.isError ?? false).toBe(false);
    const content = r.content as { type: string; mimeType?: string; data?: string }[];
    const images = content.filter(c => c.type === 'image');
    const listed = (JSON.parse(content[0]!.type === 'text' ? (content[0] as unknown as { text: string }).text : '{}') as { images: string[] }).images;
    expect(images.length).toBe(Math.min(listed.length, 8));
    expect(images.every(c => c.mimeType === 'image/png' && Buffer.from(c.data!, 'base64').equals(PNG))).toBe(true);
    await client.close();
  });
```

`test/skill.test.ts` 的"不提本期没有的工具"一条删掉；改为"提到每一个工具"已经覆盖新工具（`TOOLS` 变了它会自动要求）。

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/agent-kit/test/tools.test.ts packages/agent-kit/test/mcp.test.ts packages/agent-kit/test/skill.test.ts`
Expected: FAIL（工具不存在；SKILL.md 没提新工具）。

- [ ] **Step 3: 实现**

- `tools.ts`：三个工具的 `run` 分别调用 `blenderExec({ ws: c.ws, session: c.blender ?? defaultSession })`、`blenderView(...)`、`renderPreview(c.ws, a.id, { move: a.move, dist: c.dist, shooter: c.shooter })`。`defaultSession` 是模块级惰性单例：`blenderSpawn()` 为 `null` 时抛 `KitError('env', '找不到 Blender 4.5：设置环境变量 ARENA_BLENDER')`；导出 `closeDefaultSession()` 供服务或 CLI 退出时关闭。写入 `.arena/log.jsonl` 时对 `blender_exec` 的 `args.code` 做摘要截断（如前 200 字），完整代码只留 `.arena/blender.jsonl`。描述写清：`blender_exec` "在常驻的 Blender 会话里执行 bpy 代码（环境与 build.py 相同：有 kit、bpy 和标准骨架）；reset=true 先清空，load=<角色 id> 先执行该角色的 build.py；所有代码都会留档；会话里的改动不会进入正式构建，试好的代码要写进 build.py"；`blender_view` "渲染当前会话的画面（机位 front / side / back / three_quarter，可指定动作和帧），不计次数"；`arena_render_preview` "用对战渲染器截图：不给 move 时出三视图和每个招式的第一个生效帧，给 move 时出该招式的关键帧；都带判定圆（红 = 攻击，青 = 受击延伸）。MCP 单次最多内联返回 8 张图，超出部分请传 move 参数分批查看。需要先 arena_build；消耗 1 次预览（共 40 次）"。
- `mcp.ts`：处理结果时若 `images` 是数组，读取前 8 个文件，追加 image 内容；`serveStdio` 注册 `process.stdin.on('end')` 和 `process.on('SIGTERM')` 时调用 `closeDefaultSession()`。
- `cli.ts`：`MAP` 加 `exec`（`pnpm agent exec "<代码>" [--reset] [--load id]`）、`view`、`preview <id> [--move M]`；单次命令结束时在 `finally` 里调用 `closeDefaultSession()`。
- `acceptance.ts`：`TASK.md` 模板改为允许使用 `arena_*` 和 `blender_*` 工具，限额说明补上"预览 40 次"。
- `SKILL.md`：
  - 工具表加三行（限额列：`blender_exec`、`blender_view` 不限，`arena_render_preview` 共 40 次；并写明 MCP 单次最多内联返回 8 张图、超出部分按 `move` 分批查看，以及判定圆颜色红 = 攻击、青 = 受击延伸）；
  - 推荐流程第 3 步（搭外形）改为："在 `blender_exec` 里试 `kit.add_part`（可以先 `load` 你的角色），用 `blender_view` 看效果；满意后把代码写进 `build.py`——会话里的改动不会进入正式构建"；
  - 第 5 步后加一步"**预览自检**：`arena_render_preview` 看三视图和招式关键帧的判定圆是否在你想要的位置（次数有限，改了一批再看）"；
  - "规则要点"加："`blender_exec` 执行过的每一段代码都会被记录。"
- `README.md`：工具一节补三个工具和 `blender.jsonl` 留档。

- [ ] **Step 4: 运行，确认通过；全量回归；提交**

Run: `pnpm test && pnpm typecheck && pnpm test:blender && pnpm --filter @arena/app build`
Expected: 全部通过；`git diff --stat packages/sim/test/__snapshots__` 为空。

手动：`pnpm agent init runs/tmp-p2b --acceptance`，`node packages/agent-kit/scripts/smoke-mcp.mjs runs/tmp-p2b/.mcp.json` 应列出 11 个工具；之后 `rm -rf runs/tmp-p2b`。

```bash
git add packages/agent-kit
git commit -m "feat(agent-kit): register blender_exec, blender_view and arena_render_preview; MCP image content; SKILL.md workflow with visual self-check

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: `fight verify --fighter-dir`

**Files:**
- Modify: `packages/harness/src/cli.ts`、`packages/harness/README.md`
- Test: `packages/harness/test/verify-cli.test.ts`（新）

**Interfaces:**
- Produces: `pnpm fight verify <记录文件> [--fighter-dir <目录>]...`——可以给多次；按记录里的角色 id 在这些目录里找 `<目录>/<id>`，找不到再退回 `fighters/<id>`。把查找逻辑抽成导出函数 `resolveFighterDirs(rec: { p1: { id: string }; p2: { id: string } }, extra: string[], root?: string): [string, string]`（放在 `packages/harness/src/pack.ts`）。

- [ ] **Step 1: 写失败测试**

`packages/harness/test/verify-cli.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveFighterDirs } from '../src/pack';

describe('verify 的角色目录查找', () => {
  it('优先在 --fighter-dir 里找，找不到退回 fighters/<id>', () => {
    const extra = mkdtempSync(join(tmpdir(), 'fd-'));
    mkdirSync(join(extra, 'utsusemi'));
    const [a, b] = resolveFighterDirs({ p1: { id: 'utsusemi' }, p2: { id: 'spar-zoner' } }, [extra], '/repo');
    expect(a).toBe(join(extra, 'utsusemi'));
    expect(b).toBe(join('/repo', 'fighters', 'spar-zoner'));
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/harness/test/verify-cli.test.ts`
Expected: FAIL（`resolveFighterDirs` 未导出）。

- [ ] **Step 3: 实现**

`pack.ts` 加 `resolveFighterDirs`（`existsSync(join(d, id))` 依次找，`root` 缺省 `process.cwd()`）；`cli.ts` 的 `verify` 用 `parseArgs` 解析 `--fighter-dir`（`multiple: true`），没有 `raw.job` 时用 `resolveFighterDirs`。`README.md` 的 verify 用法补一行。

- [ ] **Step 4: 运行，确认通过；手动验证；提交**

Run: `pnpm vitest run packages/harness/test && pnpm typecheck`
Expected: PASS。

手动（P2a 验收的工作区还在时）：`pnpm fight verify runs/p2a-accept/ws1/runs/spar-045-spar-counter.json --fighter-dir runs/p2a-accept/ws1/fighters`
Expected：`✓ 回放一致`（工作区不在就跳过，写进报告）。

```bash
git add packages/harness
git commit -m "feat(harness): fight verify --fighter-dir to replay records of fighters outside fighters/

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: 准备第二次验收 ——【STOP-A，必停】

**Files:**
- Create: `docs/agent/p2b-acceptance.md`（骨架）

- [ ] **Step 1: 按清单准备**

照 `docs/agent/ACCEPTANCE.md` 的"准备"一节执行：`pnpm test` 通过、`pnpm arena:prepare` 全 `✓`、`pnpm --filter @arena/app build`（预览要用 dist）、`icacls E:\fightinggame > runs\acl-before-p2b.txt`。

- [ ] **Step 2: 建工作区**

Run: `pnpm agent init runs/p2b-accept/ws1 --acceptance`
Expected：生成 `.mcp.json`、`TASK.md`、`SKILL.md`。用 `node packages/agent-kit/scripts/smoke-mcp.mjs runs/p2b-accept/ws1/.mcp.json` 确认列出 11 个工具；确认 `.arena/` 下只有 `state.json`。

- [ ] **Step 3: 写报告骨架并提交**

`docs/agent/p2b-acceptance.md`：结构同 `docs/agent/p2a-acceptance.md`（状态行"等待用户安排验收"；1 验收设置；2 模型与宿主；3 结果；4 摩擦点；5 与 P2a 验收的对比；6 建议），第 1 节写明工作区、题目（缺省题目）、限额、本期新工具。

```bash
git add docs/agent/p2b-acceptance.md
git commit -m "docs(agent): P2b acceptance workspace prepared (awaiting user-run model attempt)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 4: ⛔ 停止，向用户汇报**

告诉用户：工作区位置、启动方式（在工作区目录开支持 MCP 的宿主，提示词"按 TASK.md 完成任务"）、墙钟开始时间、建议用与 P2a 不同的模型或宿主做对比、跑完后告诉你模型和宿主。**不要自己启动验收。**

---

### Task 9: 第二次验收报告（用户说跑完之后）

**Files:**
- Modify: `docs/agent/p2b-acceptance.md`

- [ ] **Step 1: 收集数据**（先分析日志，再运行任何会写日志的命令）

- `.arena/log.jsonl`：每个工具的调用次数、`result: 'fail'` 次数、首末时间。
- `.arena/blender.jsonl`：`blender_exec` 次数、失败次数、超时 / 重启次数、代码总行数。
- `views/`、`previews/` 下的图片数量；`state.json` 的 `used`。
- `icacls E:\fightinggame > runs\acl-after-p2b.txt`，与 `acl-before-p2b.txt` 比较。
- 工作区外是否多出文件。

- [ ] **Step 2: 独立复核**

- `pnpm fight verify <最后一场对练记录> --fighter-dir runs/p2b-accept/ws1/fighters`
- `pnpm fight batch runs/p2b-accept/ws1/.arena/submission/<id> fighters/spar-pressure fighters/spar-zoner fighters/spar-counter --repeats 5 --startX 1500,2500 --workers 6 --seed 1 --out runs/p2b-accept/batch`
- 按 `docs/balance/PROCESS.md` 的离群判据，记下作品对三个陪练的平均胜率是否 > 85%。

- [ ] **Step 3: 写报告**

填第 2–6 节。第 4 节摩擦点重点看：新工具是否被用上（会话里试建模、看图、预览判定）、看图是否改善了外形（与 P2a 的"空蝉"对比：默认人偶？部件数？）、`blender_exec` 有没有被用来做越界的事（读写工作区外文件——查 `blender.jsonl` 里的代码）、作者信息是否填写。第 6 节按"P2b 补丁 / P2c / P2d"分组，只写建议。

```bash
git add docs/agent/p2b-acceptance.md
git commit -m "docs(agent): P2b acceptance report — new visual tools in use, friction points, comparison with P2a

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

之后做全分支终审（`git merge-base main HEAD` 起算）。**合并到 `main` 需要用户确认。**
