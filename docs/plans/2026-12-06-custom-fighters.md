# 定制角色 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用户写一份需求单（角色设定、招式、宿主、模型），`pnpm custom order` 跑一次造角色，作品落到 `custom/<id>/`，在竞技场里以「定制角色」分组出现，不能进入任何正式流程。

**Architecture:** `packages/eval/src/custom/` 新建一组小模块：需求单解析（`order.ts`）、模板复制（`new-order.ts`）、任务说明拼装（`task.ts`）、已有定制作品登记与拒收（`registry.ts`）、下单运行（`run.ts`）、命令行（`cli.ts`）。运行复用 `runAttempt`；开跑前的宿主隔离检查从 `runCampaign` 里抽成 `assertHostIsolation` 共用。网页侧 `arena:prepare` 把 `custom/` 拷到 `public/custom/`，对战台和角色列表多一个分组，角色页多一栏「委托要求」。

**Tech Stack:** TypeScript（Node 24，tsx），zod，vitest；网页 Vite + Babylon（只改纯逻辑和 HTML 拼接）。

**Spec:** [docs/specs/2026-12-06-custom-fighters-design.md](../specs/2026-12-06-custom-fighters-design.md)

## Global Constraints

- 需求单字段与战役参赛配置同约束：`id` 匹配 `/^[a-z0-9][a-z0-9.@_-]*$/`；`host` ∈ `claude / grok / opencode / codex / dsh / antigravity`；`hours` 0.1–3（缺省 3）；`maxTurns` 正整数（缺省 300）；`spar` 1–200（缺省 50）；`effort`、`practice` 可选。
- 定制作品目录 `custom/<id>/` 不进 git；`custom/orders/`、`custom/config.json` 进 git。
- `custom/<id>/` 或工作区 `<root>/runs/custom/<id>/` 已存在时拒绝运行，绝不覆盖。
- 失败（未报名 / 超时 / 宿主出错）时 `custom/` 里不写任何东西。
- 拒收依据：目录里有 `custom.json`，或 `packHash` 与 `custom/*/custom.json` 中任一相同。
- 平衡规则、报名校验与正式作品完全相同，不加任何放宽开关。
- 所有面向用户的报错和输出用中文。
- 改了 `packages/` 后跑付费下单前要 `pnpm docker:image`（见 `docs/project-memory/campaign-runs.md`）；镜像指纹检查会拦住旧镜像。

## Review Focus

- Windows 换行（CRLF）写的需求单：frontmatter 和分节必须照常解析。→ Task 1 测试 `CRLF`。
- 正文里的 `#`（如 Markdown 标题 `## 招式` 或「#1 号技」）不能被当成 frontmatter 注释删掉；只有 frontmatter 内的行尾 `  # …` 才是注释。→ Task 1 测试「正文 # 不受影响」。
- 宿主运行中途抛错（进程起不来、Ctrl+C 以外的异常）：`custom/<id>/` 不能留下半成品。→ Task 5 测试「run 抛错不写 custom」。
- 报名目录在运行后被改动（哈希与 `attempt.json` 记录不符）：拒绝落盘，不能把对不上的产物当成定制作品。→ Task 5 测试「哈希不符」。
- 网页在本机从没下过单（`custom/` 不存在、`public/custom/index.json` 404）时照常打开对战台和角色列表。→ Task 7 测试 `prepareCustom` 空目录与 `customIndex` 404。

---

## 文件结构

| 文件 | 职责 |
|---|---|
| `packages/eval/src/campaign-config.ts`（改） | 导出 `HOST_IDS`、`ID_RE`，需求单复用 |
| `packages/eval/src/campaign.ts`（改） | 抽出 `assertHostIsolation` |
| `packages/eval/src/practice-check.ts`（改） | `assertPracticeReady` 参数放宽为 Pick，禁用集合加入定制作品 |
| `packages/eval/src/tournament.ts`（改） | `collectWorks` 拒收定制作品 |
| `packages/eval/src/cli.ts`（改） | `pool build` 的禁用集合加入定制作品 |
| `packages/eval/src/custom/order.ts` | 解析需求单 → `Order` |
| `packages/eval/src/custom/new-order.ts` | 由模板生成需求单 |
| `packages/eval/src/custom/task.ts` | 拼 `TASK.md` |
| `packages/eval/src/custom/registry.ts` | 读 `custom/*/custom.json`；`assertNotCustom` |
| `packages/eval/src/custom/run.ts` | `runOrder`：检查 → 运行 → 落盘 |
| `packages/eval/src/custom/cli.ts` | `pnpm custom new|order` |
| `packages/eval/src/index.ts`（改） | 导出 custom 模块 |
| `eval/tasks/public/custom-base.md` | 通用造角色说明 |
| `custom/orders/_template.md`、`custom/config.json` | 模板与运行根 |
| `package.json`、`.gitignore`（改） | `custom` 脚本；忽略作品目录与 `public/custom/` |
| `apps/arena/scripts/custom-prepare.ts`、`prepare.ts`（改） | 拷定制作品到 `public/custom/` |
| `apps/arena/src/duel-roster.ts`、`load.ts`、`roster-load.ts`（改） | 定制分组 |
| `apps/arena/src/character-model.ts`、`character-ui.ts`（改） | 委托要求栏 |
| 测试：`packages/eval/test/custom-*.test.ts`、`apps/arena/test/custom-prepare.test.ts`、`duel-roster.test.ts`、`character-model.test.ts`（改） | |

---

### Task 1: 需求单解析、模板与 `newOrder`

**Files:**
- Modify: `packages/eval/src/campaign-config.ts`（顶部常量与 schema 用到的地方）
- Create: `packages/eval/src/custom/order.ts`, `packages/eval/src/custom/new-order.ts`, `custom/orders/_template.md`, `custom/config.json`
- Modify: `.gitignore`
- Test: `packages/eval/test/custom-order.test.ts`

**Interfaces:**
- Produces:
  - `campaign-config.ts`: `export const HOST_IDS = ['claude','grok','opencode','codex','dsh','antigravity'] as const;` `export const ID_RE = /^[a-z0-9][a-z0-9.@_-]*$/;`（原 `ID` 常量改名并导出，原有 schema 改用它们，行为不变）
  - `order.ts`: `export interface OrderSection { title: string; body: string }`；`export interface Order { id: string; host: typeof HOST_IDS[number]; model: string; effort?: string; hours: number; maxTurns: number; spar: number; practice?: string; sections: OrderSection[] }`；`export const TEMPLATE_ID = 'my-fighter'`；`export function parseOrder(text: string): Order`；`export function stripComments(md: string): string`
  - `new-order.ts`: `export const ORDERS_DIR: string`（`<repo>/custom/orders`）；`export function newOrder(id: string, o?: { host?: string; model?: string; ordersDir?: string }): string`（返回新文件路径）

- [ ] **Step 1: 改 campaign-config 常量**

在 `campaign-config.ts` 里把 `const ID = /^…$/;` 改为导出的 `ID_RE`，新增 `HOST_IDS`，并让 `Contestant['host']` 与 schema 用它：

```ts
export const ID_RE = /^[a-z0-9][a-z0-9.@_-]*$/;
export const HOST_IDS = ['claude', 'grok', 'opencode', 'codex', 'dsh', 'antigravity'] as const;
export interface Contestant { id: string; host: typeof HOST_IDS[number]; model: string; effort?: string; note?: string }
// …
const id = z.string().regex(ID_RE, '只能用小写字母、数字和 . @ _ -，且以字母或数字开头');
// schema 里：host: z.enum(HOST_IDS),
```

Run: `pnpm vitest run packages/eval/test/campaign-config.test.ts` → PASS（行为不变）。

- [ ] **Step 2: 写模板与运行根配置**

`custom/orders/_template.md`：

```markdown
---
id: my-fighter              # 改成作品 id（小写字母、数字、. @ _ -）
host: claude                # claude / grok / opencode / codex / dsh / antigravity
model: claude-opus-5-5      # 宿主认的模型名；opencode 写 <provider>/<model>
effort: xhigh               # 可选，不需要就删掉这一行
hours: 3                    # 可选，0.1–3
spar: 50                    # 可选，1–200
# practice: fighter-pool-1  # 可选，去掉行首 # 启用练习池
---
## 角色设定
<!-- 身份、性格、题材。例：雷系武僧，沉默寡言。留空 = 自由发挥 -->

## 外形
<!-- 体型、服装、配色、标志性特征。例：瘦高，破旧袈裟，手臂缠电光绷带 -->

## 招式
<!-- 每行一招：名字 + 你想要的效果。例：- 掌心雷：飞行道具，出手慢但飞得快 -->

## 打法 / AI
<!-- 希望 AI 怎么打。例：远处放雷压制，对手跳过来就用上勾拳对空 -->

## 其他
<!-- 其余要求 -->
```

`custom/config.json`：

```json
{ "root": "E:/arena-runs" }
```

`.gitignore` 追加：

```
custom/*
!custom/orders/
!custom/config.json
apps/arena/public/custom/
```

- [ ] **Step 3: 写失败的测试**

`packages/eval/test/custom-order.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseOrder, stripComments } from '../src/custom/order';
import { newOrder } from '../src/custom/new-order';

const fm = (lines: string) => `---\n${lines}\n---\n`;
const ok = fm('id: thunder-monk\nhost: claude\nmodel: claude-opus-5-5') + '## 招式\n- 掌心雷\n';

describe('parseOrder', () => {
  it('合法单：缺省值与分节', () => {
    const o = parseOrder(ok);
    expect(o).toMatchObject({ id: 'thunder-monk', host: 'claude', model: 'claude-opus-5-5', hours: 3, maxTurns: 300, spar: 50 });
    expect(o.effort).toBeUndefined();
    expect(o.sections).toEqual([{ title: '招式', body: '- 掌心雷' }]);
  });
  it('frontmatter 行尾注释、整行注释被忽略；数字字段转成数字', () => {
    const o = parseOrder(fm('id: a1   # 作品 id\nhost: opencode\nmodel: opencode-go/deepseek-v4.1-flash\n# practice: fighter-pool-1\nhours: 1.5\nspar: 20') + '## 其他\n随意\n');
    expect(o).toMatchObject({ id: 'a1', host: 'opencode', hours: 1.5, spar: 20 });
    expect(o.practice).toBeUndefined();
  });
  it('CRLF', () => {
    expect(parseOrder(ok.replace(/\n/g, '\r\n')).sections[0]!.body).toBe('- 掌心雷');
  });
  it('正文 # 不受影响', () => {
    const o = parseOrder(fm('id: a\nhost: claude\nmodel: m') + '## 招式\n- #1 号技：上勾拳  # 要能浮空\n');
    expect(o.sections[0]!.body).toBe('- #1 号技：上勾拳  # 要能浮空');
  });
  it('去掉 HTML 注释；空节不保留；标题前的文字作为无标题一节', () => {
    const o = parseOrder(fm('id: a\nhost: claude\nmodel: m') + '先说一句\n## 外形\n<!-- 提示 -->\n## 招式\n<!-- 提示 -->\n- 上勾拳\n');
    expect(o.sections).toEqual([{ title: '', body: '先说一句' }, { title: '招式', body: '- 上勾拳' }]);
  });
  it.each([
    ['没有 frontmatter', '## 招式\n- a\n', /frontmatter/],
    ['缺 model', fm('id: a\nhost: claude') + '## 招式\n- a\n', /model/],
    ['多余字段', fm('id: a\nhost: claude\nmodel: m\ncolor: red') + '## 招式\n- a\n', /color/],
    ['宿主不在枚举里', fm('id: a\nhost: cursor\nmodel: m') + '## 招式\n- a\n', /host/],
    ['hours 越界', fm('id: a\nhost: claude\nmodel: m\nhours: 5') + '## 招式\n- a\n', /hours/],
    ['id 不合法', fm('id: Thunder Monk\nhost: claude\nmodel: m') + '## 招式\n- a\n', /id/],
    ['id 未改', fm('id: my-fighter\nhost: claude\nmodel: m') + '## 招式\n- a\n', /my-fighter/],
    ['所有节都为空', fm('id: a\nhost: claude\nmodel: m') + '## 招式\n<!-- x -->\n', /没有写任何要求/],
  ])('%s → 报错', (_n, text, re) => {
    expect(() => parseOrder(text)).toThrow(re);
  });
  it('stripComments 支持跨行注释', () => {
    expect(stripComments('a<!-- x\ny -->b')).toBe('ab');
  });
});

describe('newOrder', () => {
  it('复制模板、填 id / 宿主 / 模型；填上要求后能直接解析', () => {
    const dir = mkdtempSync(join(tmpdir(), 'orders-'));
    const p = newOrder('thunder-monk', { host: 'opencode', model: 'opencode-go/deepseek-v4.1-flash', ordersDir: dir });
    expect(p).toBe(join(dir, 'thunder-monk.md'));
    const text = readFileSync(p, 'utf8');
    expect(() => parseOrder(text)).toThrow(/没有写任何要求/);
    writeFileSync(p, text + '\n- 掌心雷\n');
    expect(parseOrder(readFileSync(p, 'utf8'))).toMatchObject({ id: 'thunder-monk', host: 'opencode', model: 'opencode-go/deepseek-v4.1-flash' });
  });
  it('目标已存在时拒绝；id 不合法时拒绝', () => {
    const dir = mkdtempSync(join(tmpdir(), 'orders-'));
    newOrder('a', { ordersDir: dir });
    expect(() => newOrder('a', { ordersDir: dir })).toThrow(/已存在/);
    expect(() => newOrder('A B', { ordersDir: dir })).toThrow(/id/);
    expect(existsSync(join(dir, 'A B.md'))).toBe(false);
  });
});
```

- [ ] **Step 4: 运行，确认失败**

Run: `pnpm vitest run packages/eval/test/custom-order.test.ts`
Expected: FAIL（找不到 `../src/custom/order`）

- [ ] **Step 5: 实现 `order.ts`**

```ts
import { z } from 'zod';
import { HOST_IDS, ID_RE } from '../campaign-config';

export interface OrderSection { title: string; body: string }
export interface Order {
  id: string; host: typeof HOST_IDS[number]; model: string; effort?: string;
  hours: number; maxTurns: number; spar: number; practice?: string; sections: OrderSection[];
}
export const TEMPLATE_ID = 'my-fighter';

const num = z.coerce.number();
const schema = z.object({
  id: z.string().regex(ID_RE, 'id 只能用小写字母、数字和 . @ _ -，且以字母或数字开头')
    .refine(v => v !== TEMPLATE_ID, `id 还是模板里的 ${TEMPLATE_ID}：改成这个作品的 id`),
  host: z.enum(HOST_IDS),
  model: z.string().min(1),
  effort: z.string().min(1).optional(),
  hours: num.pipe(z.number().min(0.1).max(3)).default(3),
  maxTurns: num.pipe(z.number().int().min(1)).default(300),
  spar: num.pipe(z.number().int().min(1).max(200)).default(50),
  practice: z.string().regex(ID_RE).optional(),
}).strict();

export const stripComments = (md: string) => md.replace(/<!--[\s\S]*?-->/g, '');

export function parseOrder(text: string): Order {
  const t = text.replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(t);
  if (!m) throw new Error('需求单开头要有 frontmatter（--- 包起来的 id / host / model 等）');
  const raw: Record<string, string> = {};
  for (const line of m[1]!.split('\n')) {
    const l = line.trim();
    if (!l || l.startsWith('#')) continue;
    const kv = /^([A-Za-z]+)\s*:\s*(.*?)\s*(?:\s#.*)?$/.exec(l);
    if (!kv) throw new Error(`frontmatter 这一行看不懂：${l}`);
    raw[kv[1]!] = kv[2]!;
  }
  const p = schema.safeParse(raw);
  if (!p.success) throw new Error(`需求单不合法：${p.error.issues.map(i => `${i.path.join('.') || '需求单'}: ${i.message}`).join('；')}`);
  const sections: OrderSection[] = [];
  const parts = stripComments(m[2]!).split(/^## +/m);
  const pre = parts.shift()!.trim();
  if (pre) sections.push({ title: '', body: pre });
  for (const part of parts) {
    const nl = part.indexOf('\n');
    const title = (nl < 0 ? part : part.slice(0, nl)).trim();
    const body = nl < 0 ? '' : part.slice(nl + 1).trim();
    if (body) sections.push({ title, body });
  }
  if (!sections.length) throw new Error('需求单没有写任何要求：至少在一节标题下面写点内容');
  const { effort, practice, ...rest } = p.data;
  return { ...rest, ...(effort ? { effort } : {}), ...(practice ? { practice } : {}), sections };
}
```

- [ ] **Step 6: 实现 `new-order.ts`**

```ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../anchors';
import { ID_RE } from '../campaign-config';
import { TEMPLATE_ID } from './order';

export const ORDERS_DIR = join(REPO_ROOT, 'custom', 'orders');
const TEMPLATE = join(ORDERS_DIR, '_template.md');

/** 复制模板成 `<ordersDir>/<id>.md`，填好 id（以及给出的宿主、模型）；返回文件路径 */
export function newOrder(id: string, o: { host?: string; model?: string; ordersDir?: string } = {}): string {
  if (!ID_RE.test(id) || id === TEMPLATE_ID) throw new Error(`id 不合法：${id}（只能用小写字母、数字和 . @ _ -，且以字母或数字开头）`);
  const dir = o.ordersDir ?? ORDERS_DIR;
  const p = join(dir, `${id}.md`);
  if (existsSync(p)) throw new Error(`需求单已存在：${p}`);
  let text = readFileSync(TEMPLATE, 'utf8').replace(/^id: \S+/m, `id: ${id}`);
  if (o.host) text = text.replace(/^host: \S+/m, `host: ${o.host}`);
  if (o.model) text = text.replace(/^model: \S+/m, `model: ${o.model}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(p, text);
  return p;
}
```

- [ ] **Step 7: 运行，确认通过**

Run: `pnpm vitest run packages/eval/test/custom-order.test.ts packages/eval/test/campaign-config.test.ts`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add packages/eval/src/campaign-config.ts packages/eval/src/custom/order.ts packages/eval/src/custom/new-order.ts packages/eval/test/custom-order.test.ts custom/orders/_template.md custom/config.json .gitignore
git commit -m "feat(custom): 需求单解析、模板与 newOrder"
```

---

### Task 2: 任务说明拼装

**Files:**
- Create: `eval/tasks/public/custom-base.md`, `packages/eval/src/custom/task.ts`
- Test: `packages/eval/test/custom-task.test.ts`

**Interfaces:**
- Consumes: `Order`（Task 1）
- Produces: `export const BASE_TASK: string`（`<repo>/eval/tasks/public/custom-base.md`）；`export function buildTask(order: Pick<Order, 'sections'>, base: string): string`

- [ ] **Step 1: 写通用说明 `eval/tasks/public/custom-base.md`**

```markdown
按委托人的要求造一个格斗游戏角色，并为它写战斗 AI。这是一件定制作品，不参加正式赛季的排名。

- **人形为主**：角色以两手两脚的人形为主。体型可以在规则允许的范围内调整；翅膀、尾巴不禁止，但主要招式请用手脚和身体完成。
- **动作要有力量感**：出拳要沉肩送胯，踢腿要转髋拧脚，蓄力和收招都要有过程；招式之间要有差别。
- **要好读**：不看帧数表，也能看出每一招从哪里打出、打向哪里、打到时是哪一下。
- **要能打**：招式设计和战斗 AI 都按真正比赛来做，委托人会拿它和其他角色对打。
```

- [ ] **Step 2: 写失败的测试**

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { BASE_TASK, buildTask } from '../src/custom/task';

describe('buildTask', () => {
  const t = buildTask({ sections: [{ title: '', body: '先说一句' }, { title: '招式', body: '- 掌心雷\n- 上勾拳' }] }, '通用说明\n');
  it('三部分按顺序：通用说明、委托要求、自由发挥', () => {
    const a = t.indexOf('通用说明'), b = t.indexOf('## 委托人的要求（必须做到）'), c = t.indexOf('## 没写到的部分');
    expect(a).toBe(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });
  it('各节降一级成 ###，正文原样；无标题节直接放', () => {
    expect(t).toContain('先说一句\n\n### 招式\n\n- 掌心雷\n- 上勾拳');
  });
  it('收尾说明提到自由发挥与 DESIGN.md 里的取舍', () => {
    expect(t).toMatch(/自由发挥/);
    expect(t).toMatch(/DESIGN\.md/);
  });
  it('通用说明文件存在，不含正式赛季的说法', () => {
    const base = readFileSync(BASE_TASK, 'utf8');
    expect(base).not.toMatch(/正式赛季，每个参赛者/);
    expect(base).toMatch(/定制/);
  });
});
```

Run: `pnpm vitest run packages/eval/test/custom-task.test.ts` → FAIL

- [ ] **Step 3: 实现 `task.ts`**

```ts
import { join } from 'node:path';
import { REPO_ROOT } from '../anchors';
import type { Order } from './order';

export const BASE_TASK = join(REPO_ROOT, 'eval', 'tasks', 'public', 'custom-base.md');

const TAIL = [
  '## 没写到的部分',
  '',
  '- 以上没写到的部分，包括外形细节、其余招式和 AI 打法，都由你自由发挥。',
  '- 要求和招式预算或规则冲突时，在规则内尽量贴近原意，并在 `DESIGN.md` 写明怎么取舍。',
].join('\n');

export function buildTask(order: Pick<Order, 'sections'>, base: string): string {
  const req = order.sections.map(s => (s.title ? `### ${s.title}\n\n${s.body}` : s.body)).join('\n\n');
  return `${base.trim()}\n\n## 委托人的要求（必须做到）\n\n${req}\n\n${TAIL}\n`;
}
```

- [ ] **Step 4: 运行，确认通过** — `pnpm vitest run packages/eval/test/custom-task.test.ts` → PASS

- [ ] **Step 5: Commit**

```bash
git add eval/tasks/public/custom-base.md packages/eval/src/custom/task.ts packages/eval/test/custom-task.test.ts
git commit -m "feat(custom): 拼装定制任务说明"
```

---

### Task 3: 定制作品登记与正式流程拒收

**Files:**
- Create: `packages/eval/src/custom/registry.ts`
- Modify: `packages/eval/src/tournament.ts`（`collectWorks`）, `packages/eval/src/practice-check.ts`（`assertPracticeReady`）, `packages/eval/src/cli.ts`（`pool build` 分支）
- Test: `packages/eval/test/custom-registry.test.ts`

**Interfaces:**
- Produces:
  - `export const CUSTOM_DIR: string`（`<repo>/custom`）
  - `export interface CustomMeta { kind: 'custom'; id: string; name: string; fighterId: string; host: string; model: string; effort?: string; orderHash: string; packHash: string; submissionHash: string; engine: { commit: string; dirty: boolean } | null; imageId: string | null; manual: boolean; usage: Usage | null; wallMs: number; finishedAt: string }`（`Usage` 来自 `@arena/agent-kit`）
  - `export function listCustom(root?: string): { id: string; dir: string; meta: CustomMeta }[]`（`root` 不存在返回 `[]`；只收有 `custom.json` 的子目录）
  - `export function assertNotCustom(dirs: { label: string; dir: string }[], root?: string): void`
  - `collectWorks(cfg, o: { anchorsDir?; fightersRoot?; customRoot?: string })`
  - `assertPracticeReady(cfg: Pick<CampaignConfig, 'name' | 'practice' | 'tasks'>, rows, o: { practiceRoot?; anchors?; customRoot?: string })`

- [ ] **Step 1: 写失败的测试**

```ts
import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPack } from '@arena/harness';
import { assertNotCustom, listCustom } from '../src/custom/registry';
import { collectWorks } from '../src/tournament';
import { fighter, setup } from './fixtures';

/** 在 root/<id>/ 放一个定制作品（合成角色 + custom.json） */
function custom(root: string, id: string, tag: string) {
  const dir = join(root, id);
  const submissionHash = fighter(dir, tag);
  writeFileSync(join(dir, 'custom.json'), JSON.stringify({ kind: 'custom', id, packHash: loadPack(dir).packHash, submissionHash }));
  return dir;
}

describe('listCustom', () => {
  it('目录不存在返回空；只收有 custom.json 的子目录', () => {
    expect(listCustom(join(tmpdir(), 'no-such-custom-dir'))).toEqual([]);
    const root = mkdtempSync(join(tmpdir(), 'custom-'));
    custom(root, 'a', 'x');
    mkdirSync(join(root, 'orders'));
    expect(listCustom(root).map(c => c.id)).toEqual(['a']);
  });
});

describe('assertNotCustom', () => {
  it('目录里有 custom.json 就拒绝', () => {
    const root = mkdtempSync(join(tmpdir(), 'custom-'));
    const d = custom(root, 'a', 'x');
    expect(() => assertNotCustom([{ label: '锚点 x', dir: d }], join(tmpdir(), 'no-such-custom-dir'))).toThrow(/定制作品/);
  });
  it('帧表哈希与定制作品相同就拒绝；没有定制作品时放行', () => {
    const root = mkdtempSync(join(tmpdir(), 'custom-'));
    const other = mkdtempSync(join(tmpdir(), 'w-'));
    fighter(other, 'y');
    expect(() => assertNotCustom([{ label: 'w', dir: other }], join(root, 'none'))).not.toThrow();
    custom(root, 'a', 'x');
    expect(() => assertNotCustom([{ label: 'w', dir: other }], root)).toThrow(/w.*定制作品 a/);
  });
});

describe('collectWorks 拒收定制作品', () => {
  it('参赛作品或锚点与定制作品同一件时报错', async () => {
    const { cfg, anchors } = setup();
    const root = mkdtempSync(join(tmpdir(), 'custom-'));
    custom(root, 'a', 'whatever');
    await expect(collectWorks(cfg as never, { anchorsDir: anchors, customRoot: root })).rejects.toThrow(/定制作品/);
    await expect(collectWorks(cfg as never, { anchorsDir: anchors, customRoot: join(root, 'none') })).resolves.toBeTruthy();
  });
});
```

> 注：`fixtures.fighter()` 写的合成角色 `moves.json`/`frames.json` 都一样，`packHash` 相同，所以任何一个定制夹具都会和参赛作品撞上——正好用来测拒收。`setup()` 返回 `{ root, cfg, anchors, a1 }`。

Run: `pnpm vitest run packages/eval/test/custom-registry.test.ts` → FAIL

- [ ] **Step 2: 实现 `registry.ts`**

```ts
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Usage } from '@arena/agent-kit';
import { loadPack } from '@arena/harness';
import { REPO_ROOT } from '../anchors';

export const CUSTOM_DIR = join(REPO_ROOT, 'custom');

export interface CustomMeta {
  kind: 'custom'; id: string; name: string; fighterId: string; host: string; model: string; effort?: string;
  orderHash: string; packHash: string; submissionHash: string;
  engine: { commit: string; dirty: boolean } | null; imageId: string | null; manual: boolean;
  usage: Usage | null; wallMs: number; finishedAt: string;
}

export function listCustom(root = CUSTOM_DIR): { id: string; dir: string; meta: CustomMeta }[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter(d => d.isDirectory() && existsSync(join(root, d.name, 'custom.json')))
    .map(d => ({ id: d.name, dir: join(root, d.name), meta: JSON.parse(readFileSync(join(root, d.name, 'custom.json'), 'utf8')) as CustomMeta }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** 正式流程（锚点、参赛作品、练习池）里出现定制作品就抛错 */
export function assertNotCustom(dirs: { label: string; dir: string }[], root = CUSTOM_DIR): void {
  const byPack = new Map(listCustom(root).map(c => [c.meta.packHash, c.id]));
  for (const { label, dir } of dirs) {
    if (existsSync(join(dir, 'custom.json'))) throw new Error(`${label} 是定制作品（目录里有 custom.json）：定制角色不参加正式赛`);
    if (!byPack.size) continue;
    const hit = byPack.get(loadPack(dir).packHash);
    if (hit) throw new Error(`${label} 与定制作品 ${hit} 是同一个角色（帧表哈希相同）：定制角色不参加正式赛`);
  }
}
```

- [ ] **Step 3: 接进 `collectWorks`**

`tournament.ts`：选项加 `customRoot?: string`，在两个 `return` 之前各加一行检查（镜像战分支查 entries，普通分支查 entries + anchors）：

```ts
import { assertNotCustom } from './custom/registry';
// AI 战役分支 return 前：
assertNotCustom(entries.map(e => ({ label: e.key, dir: e.dir })), o.customRoot);
// 普通分支 return 前：
assertNotCustom([...entries, ...anchors].map(e => ({ label: e.key, dir: e.dir })), o.customRoot);
```

注意：AI 战役的作品都驾驶公共角色，只要公共角色没被拿去下单就不会撞；不用特殊处理。

- [ ] **Step 4: 接进 `assertPracticeReady` 与 `pool build`**

`practice-check.ts`：

```ts
import { listCustom } from './custom/registry';
export async function assertPracticeReady(
  cfg: Pick<CampaignConfig, 'name' | 'practice' | 'tasks'>,
  rows: { status: string; workspace: string }[],
  o: { practiceRoot?: string; anchors?: { id: string; dir: string }[]; customRoot?: string } = {},
): Promise<LoadedPool | null> {
  // …原有代码不变，在 const mine = … 之前加：
  const customs = listCustom(o.customRoot).map(c => c.dir);
  if (want === 'fighter' && customs.length) forbidden.push(forbiddenFromDirs('fighter', '定制作品', customs));
```

`cli.ts` 的 `pool build` 分支：在构造 `forbidden` 的地方，造角色池额外加入 `forbiddenFromDirs('fighter', '定制作品', listCustom().map(c => c.dir))`（列表为空时不加）。

- [ ] **Step 5: 补一条练习池测试**

在 `custom-registry.test.ts` 加（`writePoolFor(root, id, kind)` 的池条目各自带不同 `glbHash`，所以把第 1 个条目原样拷成定制作品才会撞上）：

```ts
import { cpSync } from 'node:fs';
import { assertPracticeReady } from '../src/practice-check';
import { writePoolFor } from './fixtures';

it('练习池含定制作品时 assertPracticeReady 报错；不含时放行', async () => {
  const practiceRoot = mkdtempSync(join(tmpdir(), 'pools-'));
  const pool = writePoolFor(practiceRoot, 'fp1', 'fighter');
  const cfg = { name: 'c', practice: 'fp1', tasks: [{ id: 't', file: 'x' }] };
  const root = mkdtempSync(join(tmpdir(), 'custom-'));
  await expect(assertPracticeReady(cfg, [], { practiceRoot, anchors: [], customRoot: root })).resolves.toBeTruthy();
  const d = join(root, 'a');
  cpSync(join(pool.dir, 'practice-01'), d, { recursive: true });
  writeFileSync(join(d, 'custom.json'), JSON.stringify({ kind: 'custom', id: 'a', packHash: loadPack(d).packHash }));
  await expect(assertPracticeReady(cfg, [], { practiceRoot, anchors: [], customRoot: root })).rejects.toThrow(/定制作品/);
});
```

- [ ] **Step 6: 运行全部 eval 测试**

Run: `pnpm vitest run packages/eval`
Expected: PASS（新测试通过，原有测试不受影响——原有测试的 `customRoot` 缺省指向仓库 `custom/`，那里没有作品）

- [ ] **Step 7: Commit**

```bash
git add packages/eval/src/custom/registry.ts packages/eval/src/tournament.ts packages/eval/src/practice-check.ts packages/eval/src/cli.ts packages/eval/test/custom-registry.test.ts
git commit -m "feat(custom): 锚点、参赛作品、练习池拒收定制作品"
```

---

### Task 4: 抽出宿主隔离检查

**Files:**
- Modify: `packages/eval/src/campaign.ts`
- Test: `packages/eval/test/campaign.test.ts`（加一条）

**Interfaces:**
- Produces: `export function assertHostIsolation(dir: string, hosts: Iterable<string>, o?: { opencodeConfigDir?: string; home?: string }): void`

- [ ] **Step 1: 写失败的测试**（加到 `campaign.test.ts` 末尾）

```ts
import { assertHostIsolation } from '../src/campaign';

describe('assertHostIsolation', () => {
  it('父目录有说明文件时报错，干净目录放行', () => {
    const root = mkdtempSync(join(tmpdir(), 'iso-'));
    expect(() => assertHostIsolation(join(root, 'a', 'b'), ['claude'], { home: root })).not.toThrow();
    writeFileSync(join(root, 'AGENTS.md'), 'x');
    expect(() => assertHostIsolation(join(root, 'a', 'b'), ['claude'], { home: root })).toThrow(/说明文件/);
  });
  it('antigravity 全局规则只在有 antigravity 宿主时检查', () => {
    const root = mkdtempSync(join(tmpdir(), 'iso-'));
    const home = mkdtempSync(join(tmpdir(), 'home-'));
    mkdirSync(join(home, '.gemini'));
    writeFileSync(join(home, '.gemini', 'GEMINI.md'), 'x');
    expect(() => assertHostIsolation(join(root, 'w'), ['claude'], { home })).not.toThrow();
    expect(() => assertHostIsolation(join(root, 'w'), ['antigravity'], { home })).toThrow(/Antigravity/);
  });
});
```

> 注：`tmpdir()` 的父目录在本机一般没有说明文件；`isolation.test.ts` 里已有同类用法可参考。

Run: `pnpm vitest run packages/eval/test/campaign.test.ts` → FAIL（未导出）

- [ ] **Step 2: 实现并让 `runCampaign` 调用它**

```ts
export function assertHostIsolation(dir: string, hosts: Iterable<string>, o: { opencodeConfigDir?: string; home?: string } = {}): void {
  const leaks = instructionFilesAbove(dir);
  if (leaks.length) throw new Error(`工作区的父目录里有宿主会读取的说明文件或仓库标记：${leaks.join('、')}。把 root 改到仓库之外的干净目录（例如 E:/arena-runs）`);
  const hs = new Set(hosts);
  if (hs.has('opencode')) {
    const g = opencodeGlobalLeaks(o.opencodeConfigDir ?? join(homedir(), '.config', 'opencode'));
    if (g.length) throw new Error(`opencode 全局配置里有会注入参赛宿主的说明：${g.join('、')}。先移走或删掉这些设置再运行`);
  }
  if (hs.has('antigravity')) {
    const g = antigravityGlobalLeaks(o.home ?? homedir());
    if (g.length) throw new Error(`Antigravity 的全局规则会注入参赛对话：${g.join('、')}。先移走再运行`);
  }
}
```

`runCampaign` 里 `if (toRun.length) { … }` 整块换成：

```ts
if (toRun.length) assertHostIsolation(campaignDir(cfg), toRun.map(r => cfg.contestants.find(c => c.id === r.contestant)!.host), { opencodeConfigDir: o.opencodeConfigDir, home: o.home });
```

（报错文案里的「战役工作区」改成了「工作区」：先 `grep -rn "战役工作区的父目录" packages/eval/test`，有断言依赖原文就同步改断言的正则。）

- [ ] **Step 3: 运行** — `pnpm vitest run packages/eval` → PASS

- [ ] **Step 4: Commit**

```bash
git add packages/eval/src/campaign.ts packages/eval/test/campaign.test.ts
git commit -m "refactor(eval): 抽出 assertHostIsolation 供定制下单共用"
```

---

### Task 5: `runOrder`——检查、运行、落盘

**Files:**
- Create: `packages/eval/src/custom/run.ts`
- Test: `packages/eval/test/custom-run.test.ts`

**Interfaces:**
- Consumes: `parseOrder`（T1）、`buildTask`/`BASE_TASK`（T2）、`CUSTOM_DIR`/`CustomMeta`（T3）、`assertHostIsolation`（T4）、`assertPracticeReady`（T3 改过的签名）、`runAttempt`/`assertImageFresh`/`submissionHash`（`@arena/agent-kit`）、`loadPack`（`@arena/harness`）、`engineState`（`../provenance`）
- Produces:
  - `export interface RunOrderOpts { run?: typeof runAttempt; dryRun?: boolean; customRoot?: string; checkImage?: () => void; practiceRoot?: string; anchors?: { id: string; dir: string }[]; opencodeConfigDir?: string; home?: string; now?: () => Date }`
  - `export type RunOrderResult = { kind: 'dry-run'; task: string; workspace: string } | { kind: 'submitted'; dir: string; meta: CustomMeta } | { kind: 'failed'; status: string; workspace: string }`
  - `export async function runOrder(file: string, o?: RunOrderOpts): Promise<RunOrderResult>`

- [ ] **Step 1: 写失败的测试**

```ts
import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { submissionHash, type runAttempt } from '@arena/agent-kit';
import { runOrder } from '../src/custom/run';
import { FILES, fighter } from './fixtures';

type RunOpts = Parameters<typeof runAttempt>[0];
const ORDER = `---\nid: thunder-monk\nhost: claude\nmodel: claude-opus-5-5\neffort: xhigh\nhours: 2\nspar: 30\n---\n## 招式\n- 掌心雷\n`;

/** customRoot 下放 config.json（root 指向临时运行根）和需求单；返回各路径 */
function env(order = ORDER) {
  const base = mkdtempSync(join(tmpdir(), 'order-'));
  const customRoot = join(base, 'custom'), runRoot = join(base, 'runs-root');
  mkdirSync(join(customRoot, 'orders'), { recursive: true });
  writeFileSync(join(customRoot, 'config.json'), JSON.stringify({ root: runRoot }));
  const file = join(customRoot, 'orders', 'thunder-monk.md');
  writeFileSync(file, order);
  return { customRoot, runRoot, file, home: base, opts: { customRoot, home: base, checkImage: () => {} } };
}

/** 假 runAttempt：status=submitted 时在报名目录放合成角色；tamper 时报名后改文件 */
function fakeRun(status: 'submitted' | 'timeout' | 'throw', tamper = false) {
  const calls: RunOpts[] = [];
  const run = (async (o: RunOpts) => {
    calls.push(o);
    const ws = resolve(o.outRoot, `${o.host}-a${o.attempt}`);
    mkdirSync(join(ws, '.arena'), { recursive: true });
    if (status === 'throw') throw new Error('宿主崩了');
    let submission = null;
    if (status === 'submitted') {
      const dir = join(ws, '.arena', 'submission', 'monk');
      fighter(dir, 'm');
      writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ specVersion: '0.3', name: '雷霆武僧' }));
      const files = [...FILES, 'manifest.json'];
      submission = { id: 'monk', hash: submissionHash(files, dir, 2), hashVersion: 2, files, dir, imageId: 'img1' };
      if (tamper) writeFileSync(join(dir, 'build.py'), '# 改过\n');
    }
    return { host: o.host, model: o.model, workspace: ws, status, exitCode: 0, startedAt: 0, endedAt: 5000,
      usage: { inputTokens: 1, outputTokens: 2, costUsd: 0.1, model: null, turns: 3 }, nonArenaToolCalls: [], submission };
  }) as unknown as typeof runAttempt;
  return { run, calls };
}

describe('runOrder', () => {
  it('dry-run：返回拼好的任务说明，不建工作区、不调用宿主', async () => {
    const e = env(); const f = fakeRun('submitted');
    const r = await runOrder(e.file, { ...e.opts, run: f.run, dryRun: true });
    expect(r.kind).toBe('dry-run');
    expect(r.kind === 'dry-run' && r.task).toContain('- 掌心雷');
    expect(f.calls).toHaveLength(0);
    expect(existsSync(join(e.runRoot, 'runs'))).toBe(false);
  });
  it('参数与需求单一致；报名成功后落盘 custom/<id>/', async () => {
    const e = env(); const f = fakeRun('submitted');
    const r = await runOrder(e.file, { ...e.opts, run: f.run, now: () => new Date('2026-12-06T00:00:00Z') });
    expect(f.calls[0]).toMatchObject({ host: 'claude', model: 'claude-opus-5-5', effort: 'xhigh', attempt: 1, maxTurns: 300, wallMs: 2 * 3_600_000, spar: 30 });
    expect(f.calls[0]!.outRoot).toBe(join(e.runRoot, 'runs', 'custom', 'thunder-monk'));
    expect(f.calls[0]!.task).toContain('## 委托人的要求（必须做到）');
    expect(r.kind).toBe('submitted');
    const dir = join(e.customRoot, 'thunder-monk');
    for (const p of ['build.py', 'moves.json', 'manifest.json', 'out/frames.json', 'out/fighter.glb', 'out/anim.json', 'order.md', 'custom.json']) expect(existsSync(join(dir, p))).toBe(true);
    expect(readFileSync(join(dir, 'order.md'), 'utf8')).toBe(ORDER);
    const meta = JSON.parse(readFileSync(join(dir, 'custom.json'), 'utf8'));
    expect(meta).toMatchObject({ kind: 'custom', id: 'thunder-monk', name: '雷霆武僧', fighterId: 'monk', host: 'claude', model: 'claude-opus-5-5', effort: 'xhigh', imageId: 'img1', manual: false, wallMs: 5000, finishedAt: '2026-12-06T00:00:00.000Z' });
    expect(meta.packHash).toMatch(/^[0-9a-f]{64}$/);
  });
  it('custom/<id>/ 已存在时拒绝，不调用宿主', async () => {
    const e = env(); const f = fakeRun('submitted');
    mkdirSync(join(e.customRoot, 'thunder-monk'));
    await expect(runOrder(e.file, { ...e.opts, run: f.run })).rejects.toThrow(/已存在/);
    expect(f.calls).toHaveLength(0);
  });
  it('工作区已存在时拒绝', async () => {
    const e = env(); const f = fakeRun('submitted');
    mkdirSync(join(e.runRoot, 'runs', 'custom', 'thunder-monk'), { recursive: true });
    await expect(runOrder(e.file, { ...e.opts, run: f.run })).rejects.toThrow(/已存在/);
  });
  it('文件名以 _ 开头时拒绝', async () => {
    const e = env();
    const t = join(e.customRoot, 'orders', '_template.md');
    writeFileSync(t, ORDER);
    await expect(runOrder(t, e.opts)).rejects.toThrow(/模板/);
  });
  it('未报名：返回 failed，custom/ 里不写任何东西', async () => {
    const e = env(); const f = fakeRun('timeout');
    const r = await runOrder(e.file, { ...e.opts, run: f.run });
    expect(r).toMatchObject({ kind: 'failed', status: 'timeout' });
    expect(existsSync(join(e.customRoot, 'thunder-monk'))).toBe(false);
  });
  it('run 抛错不写 custom', async () => {
    const e = env(); const f = fakeRun('throw');
    await expect(runOrder(e.file, { ...e.opts, run: f.run })).rejects.toThrow(/崩了/);
    expect(existsSync(join(e.customRoot, 'thunder-monk'))).toBe(false);
  });
  it('哈希不符：拒绝落盘', async () => {
    const e = env(); const f = fakeRun('submitted', true);
    await expect(runOrder(e.file, { ...e.opts, run: f.run })).rejects.toThrow(/哈希/);
    expect(existsSync(join(e.customRoot, 'thunder-monk'))).toBe(false);
  });
  it('镜像检查失败时 dry-run 也报错', async () => {
    const e = env();
    await expect(runOrder(e.file, { ...e.opts, dryRun: true, checkImage: () => { throw new Error('镜像旧了'); } })).rejects.toThrow(/镜像旧了/);
  });
});
```

Run: `pnpm vitest run packages/eval/test/custom-run.test.ts` → FAIL

- [ ] **Step 2: 实现 `run.ts`**

```ts
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { assertImageFresh, runAttempt, submissionHash } from '@arena/agent-kit';
import { loadPack } from '@arena/harness';
import { REPO_ROOT } from '../anchors';
import { assertHostIsolation } from '../campaign';
import { assertPracticeReady } from '../practice-check';
import { engineState } from '../provenance';
import { parseOrder } from './order';
import { CUSTOM_DIR, type CustomMeta } from './registry';
import { BASE_TASK, buildTask } from './task';

export interface RunOrderOpts {
  run?: typeof runAttempt; dryRun?: boolean; customRoot?: string; checkImage?: () => void;
  practiceRoot?: string; anchors?: { id: string; dir: string }[]; opencodeConfigDir?: string; home?: string; now?: () => Date;
}
export type RunOrderResult =
  | { kind: 'dry-run'; task: string; workspace: string }
  | { kind: 'submitted'; dir: string; meta: CustomMeta }
  | { kind: 'failed'; status: string; workspace: string };

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const OUT_FILES = ['frames.json', 'fighter.glb', 'anim.json'];

export async function runOrder(file: string, o: RunOrderOpts = {}): Promise<RunOrderResult> {
  if (basename(file).startsWith('_')) throw new Error(`${basename(file)} 是模板，不能直接下单：先用 pnpm custom new <id> 复制一份`);
  const customRoot = o.customRoot ?? CUSTOM_DIR;
  const text = readFileSync(file, 'utf8');
  const order = parseOrder(text);
  const cfgPath = join(customRoot, 'config.json');
  if (!existsSync(cfgPath)) throw new Error(`缺少 ${cfgPath}：写上 {"root": "<仓库之外的运行目录>"}`);
  const { root } = JSON.parse(readFileSync(cfgPath, 'utf8')) as { root: string };
  const dest = join(customRoot, order.id);
  const outRoot = join(root, 'runs', 'custom', order.id);
  if (existsSync(dest)) throw new Error(`定制作品 ${order.id} 已存在（${dest}），不覆盖：换一个 id 重新下单`);
  if (existsSync(outRoot)) throw new Error(`工作区 ${outRoot} 已存在，不覆盖：换一个 id 重新下单`);
  assertHostIsolation(outRoot, [order.host], { opencodeConfigDir: o.opencodeConfigDir, home: o.home });
  const pool = await assertPracticeReady(
    { name: `custom-${order.id}`, practice: order.practice, tasks: [{ id: 'custom', file: '' }] }, [],
    { practiceRoot: o.practiceRoot, anchors: o.anchors, customRoot },
  );
  (o.checkImage ?? (() => assertImageFresh(REPO_ROOT)))();
  const task = buildTask(order, readFileSync(BASE_TASK, 'utf8'));
  const workspace = join(outRoot, `${order.host}-a1`);
  if (o.dryRun) return { kind: 'dry-run', task, workspace };

  const res = await (o.run ?? runAttempt)({
    host: order.host, task, outRoot, attempt: 1, model: order.model, effort: order.effort,
    maxTurns: order.maxTurns, wallMs: Math.round(order.hours * 3_600_000), spar: order.spar,
    ...(pool ? { practice: { dir: pool.dir } } : {}),
  });
  const sub = res.submission;
  if (res.status !== 'submitted' || !sub) return { kind: 'failed', status: res.status, workspace: res.workspace };

  const src = join(res.workspace, '.arena', 'submission', sub.id);
  if (submissionHash(sub.files, src, 2) !== sub.hash) throw new Error(`报名目录与报名哈希不一致：${src}（报名后被改过？）不落盘`);
  try {
    mkdirSync(join(dest, 'out'), { recursive: true });
    for (const f of sub.files) cpSync(join(src, f), join(dest, f));
    for (const f of OUT_FILES) cpSync(join(src, 'out', f), join(dest, 'out', f));
    writeFileSync(join(dest, 'order.md'), text);
    const pack = loadPack(dest);
    const meta: CustomMeta = {
      kind: 'custom', id: order.id, name: pack.manifest?.name ?? order.id, fighterId: sub.id,
      host: order.host, model: order.model, ...(order.effort ? { effort: order.effort } : {}),
      orderHash: sha(text), packHash: pack.packHash, submissionHash: sub.hash,
      engine: engineState(REPO_ROOT), imageId: sub.imageId ?? null, manual: res.manual === true,
      usage: res.manual ? null : res.usage, wallMs: res.endedAt - res.startedAt,
      finishedAt: (o.now ?? (() => new Date()))().toISOString(),
    };
    writeFileSync(join(dest, 'custom.json'), JSON.stringify(meta, null, 2) + '\n');
    return { kind: 'submitted', dir: dest, meta };
  } catch (e) {
    rmSync(dest, { recursive: true, force: true });
    throw e;
  }
}
```

> 注：`fixtures.fighter()` 写的 `fighter.glb` / `anim.json` 是占位文本；`loadPack` 只读 `moves.json`、`frames.json`、`manifest.json`（会校验，所以假报名里带 `specVersion`），`brain.js` 可缺省（退回通用 AI）。

- [ ] **Step 3: 运行，确认通过** — `pnpm vitest run packages/eval/test/custom-run.test.ts` → PASS

- [ ] **Step 4: Commit**

```bash
git add packages/eval/src/custom/run.ts packages/eval/test/custom-run.test.ts
git commit -m "feat(custom): runOrder 下单运行与落盘"
```

---

### Task 6: 命令行 `pnpm custom`

**Files:**
- Create: `packages/eval/src/custom/cli.ts`
- Modify: `package.json`（scripts）, `packages/eval/src/index.ts`

**Interfaces:**
- Consumes: `newOrder`（T1）、`runOrder`（T5）

- [ ] **Step 1: 实现 `cli.ts`**

```ts
import { parseArgs } from 'node:util';
import { relative, resolve } from 'node:path';
import { REPO_ROOT } from '../anchors';
import { newOrder } from './new-order';
import { runOrder } from './run';

const USAGE = `用法：
  pnpm custom new <id> [--host <宿主>] [--model <模型>]   由模板生成 custom/orders/<id>.md
  pnpm custom order <需求单.md> [--dry-run]               按需求单造一个定制角色（--dry-run 只检查并打印任务说明）`;

const [cmd, ...rest] = process.argv.slice(2);
const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: {
  host: { type: 'string' }, model: { type: 'string' }, 'dry-run': { type: 'boolean' },
} });

async function main(): Promise<number> {
  if (cmd === 'new' && positionals[0]) {
    const p = newOrder(positionals[0], { host: values.host, model: values.model });
    console.log(`已生成需求单：${relative(REPO_ROOT, p)}\n改好 frontmatter、在各节下面写要求，然后：pnpm custom order ${relative(REPO_ROOT, p)}`);
    return 0;
  }
  if (cmd === 'order' && positionals[0]) {
    const r = await runOrder(resolve(positionals[0]), { dryRun: values['dry-run'] });
    if (r.kind === 'dry-run') { console.log(`检查通过。工作区将建在：${r.workspace}\n\n--- TASK.md ---\n${r.task}`); return 0; }
    if (r.kind === 'failed') { console.error(`没有报名（${r.status}）。工作区保留在：${r.workspace}（看 .arena/attempt.json 与对话记录）`); return 1; }
    console.log(`定制角色 ${r.meta.name}（${r.meta.id}）已保存到 ${relative(REPO_ROOT, r.dir)}\n运行 pnpm arena:prepare 后在对战台「定制角色」分组里找到它。`);
    return 0;
  }
  console.error(USAGE);
  return 2;
}
main().then(c => { process.exitCode = c; }, e => { console.error((e as Error).message); process.exitCode = 1; });
```

根 `package.json` scripts 加：`"custom": "tsx packages/eval/src/custom/cli.ts"`。

`packages/eval/src/index.ts` 追加：

```ts
export * from './custom/order';
export * from './custom/task';
export * from './custom/registry';
export * from './custom/run';
export * from './custom/new-order';
```

- [ ] **Step 2: 手动验证**

Run: `pnpm custom`
Expected: 打印用法，退出码 2

Run: `pnpm custom new demo-check --host opencode --model opencode-go/deepseek-v4.1-flash`
Expected: 生成 `custom/orders/demo-check.md`

在 `## 招式` 下写一行 `- 测试招式`，再运行：`pnpm custom order custom/orders/demo-check.md --dry-run`
Expected: 若 Docker 镜像是新的 → 打印「检查通过」和 TASK.md；若镜像旧 → 打印镜像指纹不一致的报错（同样说明接线正确）。之后删掉 `custom/orders/demo-check.md`。

Run: `pnpm typecheck` → 无错误

- [ ] **Step 3: Commit**

```bash
git add packages/eval/src/custom/cli.ts package.json packages/eval/src/index.ts
git commit -m "feat(custom): pnpm custom new / order 命令"
```

---

### Task 7: 网页——prepare、对战台分组、角色页委托要求

**Files:**
- Create: `apps/arena/scripts/custom-prepare.ts`
- Modify: `apps/arena/scripts/prepare.ts`, `apps/arena/src/duel-roster.ts`, `apps/arena/src/load.ts`, `apps/arena/src/roster-load.ts`, `apps/arena/src/character-model.ts`, `apps/arena/src/character-ui.ts`
- Test: `apps/arena/test/custom-prepare.test.ts`（新）, `apps/arena/test/duel-roster.test.ts`, `apps/arena/test/character-model.test.ts`

**Interfaces:**
- Produces:
  - `duel-roster.ts`: `export interface CustomEntry { id: string; files: string[]; name: string; model: string; host: string; effort?: string }`；`export const G_CUSTOM = '定制角色'`；`export function customItems(list: CustomEntry[]): RosterItem[]`；`buildRoster(local, campaigns, custom: RosterItem[] = [])`
  - `custom-prepare.ts`: `export function prepareCustom(customRoot: string, pubDir: string): CustomEntry[]`
  - `load.ts`: `export async function customIndex(): Promise<CustomEntry[]>`
  - `character-model.ts`: `export function orderBody(md: string): string`

- [ ] **Step 1: 写失败的测试**

`apps/arena/test/custom-prepare.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareCustom } from '../scripts/custom-prepare';

function work(root: string, id: string) {
  const d = join(root, id);
  mkdirSync(join(d, 'out'), { recursive: true });
  for (const f of ['moves.json', 'manifest.json', 'brain.js', 'DESIGN.md', 'build.py', 'order.md']) writeFileSync(join(d, f), f);
  for (const f of ['frames.json', 'fighter.glb', 'anim.json']) writeFileSync(join(d, 'out', f), f);
  writeFileSync(join(d, 'custom.json'), JSON.stringify({ kind: 'custom', id, name: '雷霆武僧', host: 'opencode', model: 'opencode-go/deepseek-v4.1-flash', effort: 'max' }));
}

describe('prepareCustom', () => {
  it('custom/ 不存在：返回空，并写出空的 index.json', () => {
    const pub = join(mkdtempSync(join(tmpdir(), 'pub-')), 'custom');
    expect(prepareCustom(join(tmpdir(), 'no-such-custom'), pub)).toEqual([]);
    expect(JSON.parse(readFileSync(join(pub, 'index.json'), 'utf8'))).toEqual([]);
  });
  it('拷产物与网页用到的源文件，不拷 build.py；跳过没有 custom.json 的目录（如 orders/）', () => {
    const root = mkdtempSync(join(tmpdir(), 'custom-'));
    work(root, 'thunder-monk');
    mkdirSync(join(root, 'orders'));
    const pub = join(mkdtempSync(join(tmpdir(), 'pub-')), 'custom');
    const list = prepareCustom(root, pub);
    expect(list).toEqual([{ id: 'thunder-monk', name: '雷霆武僧', host: 'opencode', model: 'opencode-go/deepseek-v4.1-flash', effort: 'max', files: ['manifest.json', 'brain.js', 'DESIGN.md', 'order.md'] }]);
    for (const f of ['fighter.glb', 'frames.json', 'anim.json', 'moves.json', 'order.md']) expect(existsSync(join(pub, 'thunder-monk', f))).toBe(true);
    expect(existsSync(join(pub, 'thunder-monk', 'build.py'))).toBe(false);
  });
});
```

`apps/arena/test/duel-roster.test.ts` 追加：

```ts
import { customItems, G_CUSTOM } from '../src/duel-roster';

describe('定制角色', () => {
  const items = customItems([{ id: 'thunder-monk', files: ['manifest.json', 'order.md'], name: '雷霆武僧', host: 'opencode', model: 'opencode-go/deepseek-v4.1-flash', effort: 'max' }]);
  it('键、加载条目、标签、出处', () => {
    expect(items[0]).toMatchObject({
      key: 'custom:thunder-monk', group: G_CUSTOM, name: '雷霆武僧', model: 'deepseek-v4.1-flash · max',
      label: '雷霆武僧 · deepseek-v4.1-flash · max · 定制', source: '定制 · opencode', campaign: null, dedupe: false,
    });
    expect(items[0]!.entry).toEqual({ id: 'custom:thunder-monk', files: ['manifest.json', 'order.md'], base: '/custom/thunder-monk/' });
  });
  it('分组顺序：正式赛季 → 定制角色 → 参考；定制组不加“参考 ·”前缀', () => {
    const season = campaignItems('s2-champion', 1, null, [entry('x-a1', '/c/x/')], [work({ entryId: 'x-a1' })]);
    const local = localItems([entry('paper-crane')], new Map());
    const g = groupRoster(buildRoster(local, [season], items)).map(x => x.group);
    expect(g).toEqual(['S2 正式参赛', '定制角色', '参考 · 公共角色']);
  });
  it('没有正式赛季时定制角色排第一', () => {
    const local = localItems([entry('paper-crane')], new Map());
    expect(groupRoster(buildRoster(local, [], items)).map(x => x.group)).toEqual(['定制角色', '公共角色']);
  });
});
```

`apps/arena/test/character-model.test.ts` 追加：

```ts
import { orderBody } from '../src/character-model';

describe('orderBody', () => {
  it('去掉 frontmatter 与 HTML 注释，CRLF 也行', () => {
    expect(orderBody('---\r\nid: a\r\n---\r\n## 招式\r\n<!-- 提示 -->\r\n- 掌心雷\r\n')).toBe('## 招式\n\n- 掌心雷');
  });
  it('没有 frontmatter 时原样（去注释、修剪）', () => {
    expect(orderBody('  ## 外形\n瘦高 ')).toBe('## 外形\n瘦高');
  });
});
```

Run: `pnpm vitest run apps/arena/test` → FAIL

- [ ] **Step 2: 实现 `duel-roster.ts` 改动**

```ts
export interface CustomEntry { id: string; files: string[]; name: string; model: string; host: string; effort?: string }
export const G_CUSTOM = '定制角色';

/** 定制角色（custom/，见 docs/specs/2026-12-06-custom-fighters-design.md）：不参加正式赛 */
export function customItems(list: CustomEntry[]): RosterItem[] {
  return list.map(c => {
    const key = `custom:${c.id}`;
    const model = contestantModel({ id: c.id, host: c.host, model: c.model, effort: c.effort });
    return {
      key, entry: { id: key, files: c.files, base: `/custom/${encodeURIComponent(c.id)}/` },
      name: c.name, model, group: G_CUSTOM, label: `${withModel(c.name, model)} · 定制`,
      source: `定制 · ${c.host}`, dedupe: false, origId: c.id, campaign: null,
    };
  });
}
```

（`contestantModel` 定义在文件中部；把 `customItems` 放在它之后。）

`buildRoster` 加第三个参数并追加到末尾：

```ts
export function buildRoster(local: RosterItem[], campaigns: RosterItem[][], custom: RosterItem[] = []): RosterItem[] {
  // …原有循环…
  return [...out, ...custom];
}
```

`groupRoster`：`models` 过滤里排除 `G_CUSTOM`，返回改为：

```ts
const models = [...groups.keys()].filter(g => g !== G_CUSTOM && !season.includes(g) && !FIXED_HEAD.includes(g) && !FIXED_TAIL.includes(g)).sort();
// …rest 不变…
const custom = groups.has(G_CUSTOM) ? [{ group: G_CUSTOM, items: groups.get(G_CUSTOM)! }] : [];
return [...season.map(g => ({ group: g, items: groups.get(g)! })), ...custom, ...rest];
```

更新 `groupRoster` 的文档注释：正式赛季 → 定制角色 → 其余。

- [ ] **Step 3: 实现 `custom-prepare.ts` 并接进 `prepare.ts`**

```ts
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CustomEntry } from '../src/duel-roster';

/** 网页按需读取的可选源文件（moves.json 与 out/ 产物总是拷） */
const OPTIONAL = ['manifest.json', 'fx.json', 'brain.js', 'DESIGN.md', 'order.md'];

/** 把 custom/<id>/（冻结产物，不重建）拷到 pubDir/<id>/，写 pubDir/index.json */
export function prepareCustom(customRoot: string, pubDir: string): CustomEntry[] {
  rmSync(pubDir, { recursive: true, force: true });
  mkdirSync(pubDir, { recursive: true });
  const list: CustomEntry[] = [];
  const ids = existsSync(customRoot)
    ? readdirSync(customRoot, { withFileTypes: true }).filter(d => d.isDirectory() && existsSync(join(customRoot, d.name, 'custom.json'))).map(d => d.name).sort()
    : [];
  for (const id of ids) {
    const src = join(customRoot, id), dst = join(pubDir, id);
    const meta = JSON.parse(readFileSync(join(src, 'custom.json'), 'utf8')) as { name: string; host: string; model: string; effort?: string };
    mkdirSync(dst, { recursive: true });
    for (const f of ['fighter.glb', 'frames.json', 'anim.json']) copyFileSync(join(src, 'out', f), join(dst, f));
    copyFileSync(join(src, 'moves.json'), join(dst, 'moves.json'));
    const files = OPTIONAL.filter(f => existsSync(join(src, f)));
    for (const f of files) copyFileSync(join(src, f), join(dst, f));
    list.push({ id, files, name: meta.name, host: meta.host, model: meta.model, ...(meta.effort ? { effort: meta.effort } : {}) });
  }
  writeFileSync(join(pubDir, 'index.json'), JSON.stringify(list));
  return list;
}
```

`prepare.ts` 末尾（`console.log(\`共 …\`)` 之后）加：

```ts
import { prepareCustom } from './custom-prepare';
// …
const custom = prepareCustom(join(ROOT, 'custom'), resolve(import.meta.dirname, '../public/custom'));
console.log(`定制角色 ${custom.length} 个${custom.length ? `：${custom.map(c => c.id).join('、')}` : ''}`);
```

- [ ] **Step 4: 网页加载与角色页**

`load.ts`：

```ts
import type { CustomEntry } from './duel-roster';
/** 定制角色列表；本机没下过单（404）时为空 */
export async function customIndex(): Promise<CustomEntry[]> {
  const r = await fetch('/custom/index.json').catch(() => null);
  if (!r || !r.ok) return [];
  return (await r.json()) as CustomEntry[];
}
```

> 检查 `load.ts` 与 `duel-roster.ts` 之间不会形成运行时循环导入：`duel-roster.ts` 只 `import type` 自 `load.ts`，`load.ts` 这里也只 `import type`，没有问题。

`roster-load.ts`：

```ts
import { buildRoster, campaignItems, customItems, localItems, … } from './duel-roster';
import { …, customIndex } from './load';
// loadRoster 里：
const custom = customItems(await customIndex());
return { roster: buildRoster(localItems(local, meta), groups, custom), warnings };
```

`character-model.ts`：

```ts
/** 需求单正文：去掉 frontmatter 与 HTML 注释（提示文字），用于角色页「委托要求」 */
export function orderBody(md: string): string {
  return md.replace(/\r\n/g, '\n').replace(/^---\n[\s\S]*?\n---\n?/, '').replace(/<!--[\s\S]*?-->/g, '').replace(/\n{3,}/g, '\n\n').trim();
}
```

（测试期望 `'## 招式\n\n- 掌心雷'`：去注释后 `## 招式\n\n- 掌心雷\n`，修剪后符合；若实际多/少空行，以 `\n{3,}` 压缩规则为准调整测试期望，不改语义。）

`character-ui.ts`：`Promise.all` 里加第五项，`innerHTML` 里在「设计说明」前插一节：

```ts
import { G_CUSTOM } from './duel-roster';
import { actionOptions, characterHeader, fightHref, orderBody } from './character-model';
// Promise.all 增加：
item.group === G_CUSTOM && e.files.includes('order.md') ? fetch(fighterBase(e) + 'order.md').then(r => (r.ok ? r.text() : null)).catch(() => null) : Promise.resolve(null),
// 解构：const [fighter, board, design, frames, order] = …
// 模板里「<h2>设计说明</h2>」之前：
${order !== null ? `<h2>委托要求</h2>${mdToHtml(orderBody(order))}` : ''}
```

- [ ] **Step 5: 运行测试与类型检查**

Run: `pnpm vitest run apps/arena/test` → PASS
Run: `pnpm typecheck` → 无错误

- [ ] **Step 6: 浏览器验证**

1. 造一个本地假定制作品：把任一已构建公共角色（如 `fighters/iron-tide/`，需先 `pnpm arena:prepare` 保证有 `out/`）的 `moves.json`、`manifest.json`、`brain.js`、`out/` 拷到 `custom/verify-demo/`，再写 `custom/verify-demo/order.md`（frontmatter + `## 招式\n- 测试`）和 `custom/verify-demo/custom.json`（`{"kind":"custom","id":"verify-demo","name":"验证用","host":"claude","model":"claude-opus-5-5"}`）。
2. `pnpm arena:prepare`，确认输出「定制角色 1 个：verify-demo」。
3. 用 preview_start 启动竞技场（`.claude/launch.json` 没有就按 `pnpm arena`、端口 5190 建一条），打开 `?mode=roster`：有「定制角色」分组，排在正式参赛后面。
4. 点卡片进角色页：显示「委托要求」，内容是「招式 / - 测试」，没有 frontmatter 和注释。
5. 打开 `?mode=fight&p1=custom:verify-demo`：能加载、开打。
6. 控制台无报错。截图作为证据。
7. 删掉 `custom/verify-demo/`，重新 `pnpm arena:prepare`。

- [ ] **Step 7: Commit**

```bash
git add apps/arena/scripts/custom-prepare.ts apps/arena/scripts/prepare.ts apps/arena/src/duel-roster.ts apps/arena/src/load.ts apps/arena/src/roster-load.ts apps/arena/src/character-model.ts apps/arena/src/character-ui.ts apps/arena/test/custom-prepare.test.ts apps/arena/test/duel-roster.test.ts apps/arena/test/character-model.test.ts
git commit -m "feat(arena): 定制角色分组与角色页委托要求"
```

---

### Task 8: 文档与全量检查

**Files:**
- Modify: `eval/README.md`, `docs/project-memory/README.md`, `docs/specs/2026-12-06-custom-fighters-design.md`（状态行）

- [ ] **Step 1: `eval/README.md` 加一节「定制角色」**

```markdown
## 定制角色（`custom/`）

按需求单指定宿主和模型造一个角色，**不参加正式赛**。设计见 `docs/specs/2026-12-06-custom-fighters-design.md`。

    pnpm custom new <id> [--host <宿主>] [--model <模型>]   # 由 custom/orders/_template.md 生成需求单
    pnpm custom order custom/orders/<id>.md [--dry-run]     # 下单；--dry-run 只检查并打印 TASK.md

- 需求单进 git；作品 `custom/<id>/`（源文件、冻结的 `out/`、`order.md`、`custom.json`）不进 git。
- 运行根在 `custom/config.json`，必须在仓库之外；工作区 `<root>/runs/custom/<id>/`。开跑前检查与战役相同（说明文件、宿主全局配置、Docker 镜像指纹）。
- `custom/<id>/` 或工作区已存在时拒绝；没报名时 `custom/` 不写任何东西。
- 锚点、参赛作品（`collectWorks`）、练习池（开跑前与 `pool build`）遇到定制作品（目录有 `custom.json` 或帧表哈希相同）一律拒收。
- `pnpm arena:prepare` 把作品拷到 `apps/arena/public/custom/`，对战台与角色列表里是「定制角色」分组，角色页显示「委托要求」。
```

- [ ] **Step 2: 规格状态行改为「已实现」；项目记忆入口补上命令**

`docs/specs/2026-12-06-custom-fighters-design.md` 第 4 行：`- 状态：已实现（实施计划 docs/plans/2026-12-06-custom-fighters.md）`

`docs/project-memory/README.md` 里定制角色那条，句末补：`用法见 eval/README.md「定制角色」一节。`

- [ ] **Step 3: 全量检查**

Run: `pnpm test` → 全部 PASS
Run: `pnpm typecheck` → 无错误

- [ ] **Step 4: Commit**

```bash
git add eval/README.md docs/project-memory/README.md docs/specs/2026-12-06-custom-fighters-design.md
git commit -m "docs: 定制角色用法与状态"
```

- [ ] **Step 5: 付费真跑（需用户同意后才做）**

向用户报估算（opencode + deepseek，参考 `campaign-runs.md`：fighter 题一次的轮数与花费），同意后：`pnpm docker:image`（`packages/` 改过）→ 用一份真实需求单 `pnpm custom order …` → `pnpm arena:prepare` → 浏览器里看成品。
