# P3d 前置：opencode 宿主与评测隔离 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** P3d 付费战役开跑前的两件事：(1) deepseek 改用 **opencode CLI**（OpenCode Go 的 `opencode-go/deepseek-v4.1-flash`），不再借 claude CLI + 全局配置；grok 继续用 **grok CLI** 的 `grok-4.6`（用户 2026-11-29 裁定）。(2) 修掉 p2-first 暴露的隔离漏洞：宿主会沿目录向上读到仓库根目录的 `AGENTS.md` / `CLAUDE.md`。

**背景（2026-11-29 排查）：** p2-first 的工作区在仓库的 `runs/` 下。对话记录显示：deepseek@claude 的 a1、a3 在思考里引用了"项目约定用中文回复""AGENTS.md / docs/project-memory 管项目记忆"；grok 的 a2 写到"注意到 AGENTS.md 与任务指令存在冲突"；claude CLI 还挂上了用户 Claude Code 在该项目的自动记忆目录。内容是中文回复约定与项目记忆规则，与格斗设计关系不大，但违反了"相同条件、隔离"的评测协议，需要在 p2-first 报告里如实记录。

**Architecture:**
1. **opencode 宿主**：`HOSTS.opencode`。每次尝试在工作区写 `opencode.json`：只配一个本地 MCP 服务器 `arena`；`tools` 里 `"*": false, "arena_*": true`（已在本机用 `opencode debug agent build` 验证：bash、read、edit、write、glob、grep、task、webfetch、websearch、todowrite、skill 全部为 false）；关自动更新与分享；限制步数。启动命令 `opencode run --format json --pure -m <模型> --dir <工作区> -f <prompt.md> <短消息>`，环境变量 `OPENCODE_DISABLE_CLAUDE_CODE=1`（不读 Claude Code 的全局说明与技能）。opencode 给 MCP 工具加服务器名前缀，工具名形如 `arena_arena_spar`。
2. **用量解析**：opencode 的 `--format json` 事件流（`step_finish` 带 tokens 与 cost，`tool_use` 带工具名）单独写解析器，以一次真实小调用录下的样例为测试夹具。
3. **评测隔离**：战役工作区移到仓库外（`E:\arena-runs`，用户默认选项）；`runCampaign` 开跑前检查工作区的每一级父目录，出现 `AGENTS.md`、`CLAUDE.md`、`GROK.md`、`.git`、`opencode.json`、`.opencode/` 任何一个就拒绝运行。
4. **文档**：p2-first 报告加已知局限 9；配置改为 `deepseek-v4.1-flash@opencode` + `grok-4.6@grok`，`root` 为 `E:/arena-runs`。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§8.3 评测协议："相同的任务说明、限额、墙钟与隔离"）。上一份计划：`docs/plans/2026-11-29-p3d-ai-mirror.md`（Part B 仍按那份计划执行，只换参赛配置）。

## Global Constraints

- 不改 `packages/sim`、`packages/spec/src/schema.ts`、`packages/spec/src/balance.ts`、`REACTION_DELAY`、评分口径与赛果 id。
- **付费**：Task 1 的探测会真实调用一次模型（一句话、预计远低于 0.01 美元），执行前向用户说明并取得同意；本计划其余步骤不调用模型。P3d 正式战役仍按原计划 Part B 单独确认。
- 不读取、不打印任何 API 密钥或凭据文件（`~/.local/share/opencode/auth.json` 等）；排查配置时只看字段名。
- 不修改用户的全局配置（`~/.config/opencode/`、`~/.claude/`、`~/.grok/`）。
- 不提交 `runs/`、`apps/arena/public/`、`docs/project-memory/`；探测样例去掉会话 id 以外的个人信息后作为测试夹具提交（见 Task 1）。
- 合并、推送需用户确认；在 worktree 里开发。
- 换行符 LF（脚本 `newline=''` 读写；含转义的代码用编辑器工具写）。

## Review Focus

1. **opencode 读到全局或项目的说明文件 / 技能**：预期工作区 `opencode.json` + `OPENCODE_DISABLE_CLAUDE_CODE=1` + `--pure` 下，agent 的工具只有 `arena_*`；工作区在仓库外，父目录检查通过。（Task 2 测试 `opencode.json 只开放 arena 工具`；Task 3 测试 `父目录有说明文件：拒绝运行`）
2. **opencode 的工具名前缀**：`arena_arena_*` 必须算作 arena 调用，不被记成越界工具；其他工具名（如 `bash`、`read`）必须算越界。（Task 2 测试）
3. **用量解析遇到中断的事件流**（宿主被墙钟杀掉、最后一行不完整）：预期按已收到的 `step_finish` 汇总，不抛错。（Task 2 测试）
4. **战役根目录在仓库外**：发布、循环赛、账本仍能找到工作区与题目文件（题目文件相对仓库，工作区相对 root）。（Task 3 测试）
5. **claude / grok 宿主行为不变**：原有 hosts / runner 测试全部通过。

---

### Task 1: 探测 opencode 的事件格式（需用户同意一次极小的付费调用）

**Files:**
- Create: `packages/agent-kit/test/fixtures/opencode-run.jsonl`（探测输出，脱敏后提交）

- [ ] **Step 1: 免费检查**（不调用模型）

在一个系统临时目录里写 `opencode.json`（内容即 Task 2 的 `opencodeConfig()` 输出，MCP 命令先用 `node -e "setInterval(()=>{},1e3)"` 占位），运行 `opencode debug agent build`，只打印 `tools` 与 `steps`（或 `maxSteps`）字段：确认内置工具全为 false、步数上限字段被识别。若步数字段名不对，按 `opencode debug agent build` 实际接受的名字改，记 Ruling。

- [ ] **Step 2: 向用户说明并取得同意**

说明：在临时目录里用 `opencode-go/deepseek-v4.1-flash` 发一句"只回答 ok"，并挂一个真实的 arena MCP 服务器（指向一个临时 AI 工作区），让模型调用一次 `arena_status`；预计费用远低于 0.01 美元（计入 OpenCode Go 套餐）。**用户同意后才运行。**

- [ ] **Step 3: 探测**

```bash
opencode run --format json --pure -m opencode-go/deepseek-v4.1-flash --dir <临时工作区> -f <临时 prompt.md> "调用一次 arena_status 工具，然后只回答 ok"
```

环境变量 `OPENCODE_DISABLE_CLAUDE_CODE=1`。把 stdout 存成样例；记录：事件类型名、`tool_use` 里工具名的字段与取值（预期 `arena_arena_status`）、`step_finish` 里 tokens 与 cost 的字段、退出码。样例里的会话 id、绝对路径替换成占位符后存为 `packages/agent-kit/test/fixtures/opencode-run.jsonl`。**任何字段与下面 Task 2 的假设不同，以样例为准改 Task 2 的解析器与测试，并记 Ruling。**

预期事件（来自 opencode 源码的 `run --format json`，以样例为准）：
```json
{"type":"step_start","sessionID":"…","part":{"type":"step-start"}}
{"type":"tool_use","sessionID":"…","part":{"type":"tool","tool":"arena_arena_status","state":{"status":"completed"}}}
{"type":"step_finish","sessionID":"…","part":{"type":"step-finish","tokens":{"input":1200,"output":40,"reasoning":0,"cache":{"read":0,"write":0}},"cost":0.0003}}
{"type":"text","sessionID":"…","part":{"type":"text","text":"ok"}}
```

- [ ] **Step 4: 提交样例**

```bash
git add packages/agent-kit/test/fixtures/opencode-run.jsonl
git commit -m "test(agent-kit): recorded opencode run --format json sample (anonymised) for the host parser"
```

---

### Task 2: opencode 宿主

**Files:**
- Modify: `packages/agent-kit/src/hosts.ts`、`packages/agent-kit/src/runner.ts`
- Test: `packages/agent-kit/test/hosts.test.ts`（加用例）、`packages/agent-kit/test/runner.test.ts`（加用例）

**Interfaces:**
- Produces（Task 3 依赖）：`HostSpec.id: 'claude' | 'grok' | 'opencode'`；`HOSTS.opencode`；`opencodeConfig(o: { ws: string; mcp: { command: string; args: string[]; env: Record<string, string> }; maxTurns: number }): object`；`RunAttemptOpts.host: 'claude' | 'grok' | 'opencode'`。

- [ ] **Step 1: 写失败的测试**（`hosts.test.ts`）

```ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HOSTS, opencodeConfig } from '../src/hosts';

const sample = readFileSync(resolve(import.meta.dirname, 'fixtures/opencode-run.jsonl'), 'utf8');

describe('opencode 宿主', () => {
  it('启动参数：json 事件流、--pure、模型、工作区、提示文件作为附件', () => {
    const a = HOSTS.opencode.args({ ws: 'W', mcpConfig: 'M', promptFile: 'P', model: 'opencode-go/deepseek-v4.1-flash', maxTurns: 300 });
    expect(a.slice(0, 2)).toEqual(['run', '--format']);
    expect(a).toEqual(expect.arrayContaining(['json', '--pure', '-m', 'opencode-go/deepseek-v4.1-flash', '--dir', 'W', '-f', 'P']));
    expect(HOSTS.opencode.stdinPrompt).toBeFalsy();
  });
  it('opencode.json 只开放 arena 工具，关自动更新与分享，限制步数', () => {
    const c = opencodeConfig({ ws: 'W', mcp: { command: 'node', args: ['cli.ts', 'mcp'], env: { A: '1' } }, maxTurns: 300 }) as Record<string, any>;
    expect(c.tools).toEqual({ '*': false, 'arena_*': true });
    expect(c.mcp.arena).toMatchObject({ type: 'local', command: ['node', 'cli.ts', 'mcp'], environment: { A: '1' }, enabled: true });
    expect(c.autoupdate).toBe(false);
    expect(c.share).toBe('disabled');
    expect(c.agent.build.steps).toBe(300);
  });
  it('工具调用：arena_arena_* 记成 arena 调用；用量按 step_finish 汇总', () => {
    const calls = HOSTS.opencode.toolCalls(sample);
    expect(calls).toContain('arena_arena_status');
    const u = HOSTS.opencode.parseUsage(sample);
    expect(u.inputTokens).toBeGreaterThan(0);
    expect(u.outputTokens).toBeGreaterThan(0);
    expect(u.turns).toBeGreaterThan(0);
    expect(u.costUsd).not.toBeNull();
  });
  it('事件流被截断（最后一行不完整）：按已收到的部分汇总，不抛错', () => {
    const cut = sample.slice(0, sample.length - 20);
    expect(() => HOSTS.opencode.parseUsage(cut)).not.toThrow();
  });
});
```

`runner.test.ts` 加一条：用假宿主（`spawn` 注入）以 `host: 'opencode'` 跑一次，断言工作区里写了 `opencode.json`、其 `mcp.arena.command` 指向仓库的 tsx 与 agent-kit cli、`environment` 含 `ARENA_RUN_ID`；假宿主输出里含 `{"type":"tool_use","part":{"tool":"bash"}}` 与 `{"type":"tool_use","part":{"tool":"arena_arena_status"}}` 时，`nonArenaToolCalls` 只有 `bash`；spawn 收到的环境变量里 `OPENCODE_DISABLE_CLAUDE_CODE === '1'`。（照该文件已有的假宿主用例的写法组织。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run packages/agent-kit/test/hosts.test.ts packages/agent-kit/test/runner.test.ts`
Expected: FAIL —— `HOSTS.opencode`、`opencodeConfig` 不存在。

- [ ] **Step 3: 实现**

`hosts.ts`：
- `HostSpec.id` 改为 `'claude' | 'grok' | 'opencode'`；`HOSTS` 的类型改为 `Record<'claude' | 'grok' | 'opencode', HostSpec>`。
- 加：
  ```ts
  /** opencode 工作区配置：只开放 arena MCP 工具；关自动更新与分享；限制步数 */
  export function opencodeConfig(o: { ws: string; mcp: { command: string; args: string[]; env: Record<string, string> }; maxTurns: number }): object {
    return {
      $schema: 'https://opencode.ai/config.json',
      autoupdate: false,
      share: 'disabled',
      mcp: { arena: { type: 'local', command: [o.mcp.command, ...o.mcp.args], environment: o.mcp.env, enabled: true } },
      tools: { '*': false, 'arena_*': true },
      agent: { build: { steps: o.maxTurns } },
    };
  }

  type Ev = { type?: unknown; part?: { tool?: unknown; tokens?: { input?: unknown; output?: unknown; reasoning?: unknown }; cost?: unknown } };

  function opencodeToolCalls(transcript: string): string[] {
    return parseJsonLines(transcript)
      .map(o => o as Ev)
      .filter(o => o.type === 'tool_use' && typeof o.part?.tool === 'string')
      .map(o => o.part!.tool as string);
  }

  function opencodeUsage(transcript: string): Usage {
    let input = 0, output = 0, cost = 0, steps = 0, sawCost = false;
    for (const o of parseJsonLines(transcript) as Ev[]) {
      if (o.type !== 'step_finish') continue;
      steps++;
      input += num(o.part?.tokens?.input) ?? 0;
      output += (num(o.part?.tokens?.output) ?? 0) + (num(o.part?.tokens?.reasoning) ?? 0);
      const c = num(o.part?.cost);
      if (c !== null) { cost += c; sawCost = true; }
    }
    return { inputTokens: steps ? input : null, outputTokens: steps ? output : null, costUsd: sawCost ? cost : null, model: null, turns: steps || null };
  }
  ```
- `HOSTS` 加：
  ```ts
  opencode: {
    id: 'opencode',
    command: 'opencode',
    args: o => [
      'run', '--format', 'json', '--pure',
      ...(o.model ? ['-m', o.model] : []),
      ...(o.effort ? ['--variant', o.effort] : []),
      '--dir', o.ws,
      '-f', o.promptFile,
      '按附件里的任务说明完成任务：先读 SKILL.md 的流程，只用 arena 工具，最后报名并总结。',
    ],
    parseUsage: opencodeUsage,
    toolCalls: opencodeToolCalls,
  },
  ```

`runner.ts`：
- `RunAttemptOpts.host` 改为 `'claude' | 'grok' | 'opencode'`。
- 在写 grok 的 `config.toml` 那段之后加：
  ```ts
  if (o.host === 'opencode') {
    const mcpCfg = JSON.parse(readFileSync(join(ws.root, '.mcp.json'), 'utf8')) as { mcpServers: { arena: { command: string; args: string[]; env?: Record<string, string> } } };
    const a = mcpCfg.mcpServers.arena;
    writeFileSync(join(ws.root, 'opencode.json'), JSON.stringify(opencodeConfig({ ws: ws.root, mcp: { command: a.command, args: a.args, env: { ...mcpEnv, ...a.env } }, maxTurns }), null, 2) + '\n');
  }
  ```
- spawn 的 `env` 改为 `env: { ...hostEnv(process.env), ...(o.host === 'opencode' ? { OPENCODE_DISABLE_CLAUDE_CODE: '1' } : {}) }`。
- `isAllowedCall` 加 `|| (o.host === 'opencode' && name.startsWith('arena_arena_'))`。

（`opencode.json` 在工作区根目录：模型的工具里没有任何文件读写，看不到也改不了它；它属于组织方文件，与 `.mcp.json` 同类。）

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run packages/agent-kit` 和 `pnpm typecheck`
Expected: 全部通过（claude / grok 原有用例不变）。

- [ ] **Step 5: 提交**

```bash
git add packages/agent-kit/src/hosts.ts packages/agent-kit/src/runner.ts packages/agent-kit/test/hosts.test.ts packages/agent-kit/test/runner.test.ts
git commit -m "feat(agent-kit): opencode host — workspace opencode.json exposing only arena MCP tools, json event usage parsing, arena_arena_* treated as arena calls"
```

---

### Task 3: 评测隔离：工作区在仓库外 + 父目录检查

**Files:**
- Modify: `packages/eval/src/campaign-config.ts`（host 枚举加 `opencode`）、`packages/eval/src/campaign.ts`
- Test: `packages/eval/test/campaign.test.ts`（或新建 `isolation.test.ts`）

**Interfaces:**
- Produces: `instructionFilesAbove(dir: string): string[]`（返回找到的路径）；`runCampaign` 在非 dry-run 时对 `campaignDir(cfg)` 调用它，非空就抛错。

- [ ] **Step 1: 写失败的测试**

```ts
import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { instructionFilesAbove, runCampaign } from '../src/campaign';

describe('评测隔离', () => {
  it('父目录里有 AGENTS.md / CLAUDE.md / .git 等：全部找出来', () => {
    const root = mkdtempSync(join(tmpdir(), 'iso-'));
    writeFileSync(join(root, 'AGENTS.md'), 'x');
    mkdirSync(join(root, '.git'));
    const deep = join(root, 'a', 'b');
    mkdirSync(deep, { recursive: true });
    expect(instructionFilesAbove(deep).sort()).toEqual([join(root, '.git'), join(root, 'AGENTS.md')].sort());
  });
  it('干净的目录：空', () => {
    const root = mkdtempSync(join(tmpdir(), 'iso-'));
    expect(instructionFilesAbove(join(root, 'x'))).toEqual([]);
  });
  it('战役根在有说明文件的目录下：拒绝运行，且不调用宿主', async () => {
    const root = mkdtempSync(join(tmpdir(), 'iso-'));
    writeFileSync(join(root, 'CLAUDE.md'), 'x');
    let called = 0;
    const cfg = { name: 'c', root, attempts: 1, maxTurns: 1, hours: 1, contestants: [{ id: 'a', host: 'opencode', model: 'm' }], tasks: [{ id: 't', file: 'eval/tasks/public/lure-and-punish.md' }] };
    await expect(runCampaign(cfg as never, { run: async () => { called++; return {} as never; } })).rejects.toThrow(/说明文件.*CLAUDE\.md/);
    expect(called).toBe(0);
  });
});
```

（系统临时目录的父链上若本身就有这些文件，测试会误报：先在本机确认 `%TEMP%` 的各级父目录干净；若不干净，测试改在 `E:\arena-runs-test\` 下建目录，并记 Ruling。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run packages/eval/test/isolation.test.ts`
Expected: FAIL —— `instructionFilesAbove` 不存在。

- [ ] **Step 3: 实现**

`campaign-config.ts`：host 枚举改为 `z.enum(['claude', 'grok', 'opencode'])`，`Contestant.host` 类型同步。

`campaign.ts`：
```ts
/** 宿主会沿目录向上读取的说明文件与仓库标记：评测工作区的任何一级父目录都不能有 */
const INSTRUCTION_MARKERS = ['AGENTS.md', 'CLAUDE.md', 'GROK.md', '.git', 'opencode.json', 'opencode.jsonc', '.opencode'];

export function instructionFilesAbove(dir: string): string[] {
  const found: string[] = [];
  let d = resolve(dir);
  for (;;) {
    for (const m of INSTRUCTION_MARKERS) if (existsSync(join(d, m))) found.push(join(d, m));
    const up = dirname(d);
    if (up === d) break;
    d = up;
  }
  return found;
}
```
`runCampaign` 里 `if (o.dryRun) return rows;` 之后加：
```ts
const leaks = instructionFilesAbove(campaignDir(cfg));
if (leaks.length) throw new Error(`战役工作区的父目录里有宿主会读取的说明文件或仓库标记：${leaks.join('、')}。把配置的 root 改到仓库之外的干净目录（例如 E:/arena-runs）`);
```
（`resolve`、`dirname` 从 `node:path` 导入；只检查战役自己的目录链，不检查用户主目录下的全局配置——那些由各宿主的参数关闭。）

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run packages/eval` 和 `pnpm typecheck`
Expected: 全部通过。

- [ ] **Step 5: 提交**

```bash
git add packages/eval/src/campaign-config.ts packages/eval/src/campaign.ts packages/eval/test/isolation.test.ts
git commit -m "feat(eval): campaigns refuse to run under any directory with AGENTS.md/CLAUDE.md/.git or opencode config; opencode host allowed in configs"
```

---

### Task 4: 配置与文档

**Files:** `eval/campaigns/p3d-mirror.json`、`docs/eval/p2-first.md`、`eval/README.md`

- [ ] **Step 1: 配置** `eval/campaigns/p3d-mirror.json` 的 `contestants` 与 `root` 改为：

```json
  "root": "E:/arena-runs",
  "contestants": [
    { "id": "deepseek-v4.1-flash@opencode", "host": "opencode", "model": "opencode-go/deepseek-v4.1-flash", "note": "opencode CLI，OpenCode Go 套餐" },
    { "id": "grok-4.6@grok", "host": "grok", "model": "grok-4.6", "effort": "xhigh" }
  ],
```

运行 `pnpm eval campaign eval/campaigns/p3d-mirror.json --dry-run`：Expected 列出 6 次尝试，工作区路径在 `E:\arena-runs\runs\campaigns\p3d-mirror\` 下。

- [ ] **Step 2: p2-first 报告** `docs/eval/p2-first.md` 的"已知局限"末尾加：

```markdown
9. **宿主读到了仓库的说明文件。** 工作区建在仓库的 `runs/` 下，两个宿主都会沿目录向上读取 `AGENTS.md` / `CLAUDE.md`（内容是中文回复约定与项目记忆规则），claude CLI 还挂上了组织方 Claude Code 在该项目的自动记忆目录。对话记录里 deepseek a1、a3 与 grok a2 的思考提到了这些内容，三者都选择遵守任务的工具限制。内容与格斗设计无关，预计对比分影响很小，但违反了隔离要求。2026-11-29 起战役工作区放在仓库之外，开跑前检查各级父目录（见 `docs/plans/2026-11-29-p3d-opencode-host.md`）。
```

- [ ] **Step 3:** `eval/README.md` 加一段：

```markdown
## 宿主与隔离

参赛配置的 `host` 可选 `claude`、`grok`、`opencode`。opencode 宿主在工作区写 `opencode.json`，只开放 arena MCP 工具（内置工具全部关闭），并设 `OPENCODE_DISABLE_CLAUDE_CODE=1`；模型写法为 `<provider>/<model>`（例如 `opencode-go/deepseek-v4.1-flash`）。战役的 `root` 必须在任何仓库之外：开跑前检查工作区各级父目录里有没有 `AGENTS.md`、`CLAUDE.md`、`GROK.md`、`.git`、opencode 配置，有就拒绝运行。
```

- [ ] **Step 4:** 全量测试与提交：

```bash
pnpm typecheck && pnpm test
git add eval/campaigns/p3d-mirror.json docs/eval/p2-first.md eval/README.md
git commit -m "eval: p3d-mirror uses deepseek-v4.1-flash via opencode and grok-4.6 via grok CLI, workspaces outside the repo; p2-first notes the instruction-file leak"
```

本计划到此结束；P3d 正式战役仍按 `docs/plans/2026-11-29-p3d-ai-mirror.md` Part B，开跑前单独征得用户同意。
