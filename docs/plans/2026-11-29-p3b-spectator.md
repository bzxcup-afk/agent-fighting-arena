# P3b 观战页 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 观众能点开任意一件作品，看它的设计说明、帧数据和成本，并与它在循环赛里"实际怎么打"的统计放在一起对照；看回放时能随时看到双方当前招式所处的帧段和血量曲线。对应 spec §10 P3 的"观战页（作品卡、逐帧分析、设计说明对照）"。

**Architecture:**
1. **发布时算好使用统计**（用户 2026-11-29 裁定）：`planBoard` 从每场回放的逐局战报（`record.telemetry`）汇总每件作品在自带 AI、通用 AI 两种循环赛里每个招式的使用次数、命中 / 被挡 / 挥空、伤害，以及被确反次数，写进 `BoardWork.usage`；同时把报名记录里的成本明细、是否用默认人偶写进 board，把 `DESIGN.md` 拷进作品目录。board 内容变了，p2-first 重新发布会成为 **v2**（对局与回放摘要不变）；v1 保持原样，前端对没有这些字段的旧版本显示"此版本没有使用统计"。
2. **作品页** `?mode=work&campaign=&v=&entry=[&set=own|generic]`：左栏渲染 `DESIGN.md`（自写的安全 Markdown 子集，全部先转义），右栏是招式表（帧数据 + 成本 + 实际使用统计 + 提示标签），下方是逐个对手的战绩与回放链接。排名页的作品卡加"作品页"链接。
3. **逐帧分析**：回放页常驻一个帧面板（双方当前招式、前摇 / 生效 / 收招第几帧、命中与被防的帧数优势、血量与能量），以及整场血量曲线（标出每局结束，点曲线跳到对应帧）。`ReplayPlayer` 在构造时顺手记下每帧双方血量。
4. 不调用任何付费模型；不改判定、不改评分口径。

**Tech Stack:** TypeScript、Vitest、Vite 7、Babylon.js 8（只用于已有的回放 / 预览页）、内联 SVG。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§7 渲染与调试层、§8.3 评测协议、§10 分期）。上一份计划：`docs/plans/2026-11-29-p3a-versioned-results.md`（版本目录、赛果 id、账本；本计划沿用）。

## Global Constraints

- 不改 `packages/sim`、`packages/spec/src/schema.ts`、`packages/spec/src/balance.ts`、`REACTION_DELAY`。
- 不改评分口径（`packages/eval/src/score.ts` 只读）；不改回放的内容核对与赛果 id 的算法（`resultId` 只读）。
- 不调用任何付费模型；本计划没有付费步骤。
- 不提交 `docs/project-memory/`、`eval/tasks/private/`、`runs/`、`apps/arena/public/` 下的生成物；**要提交** `eval/results/p2-first.json` 新增的 v2 条目。
- 合并到 `main`、推送都需要用户确认。
- 主检出 `E:\fightinggame` 被多个会话共用：在 worktree 里开发，不切主检出的分支。
- 所有界面文字用中文；所有插值进 HTML 的文本都经过转义（`DESIGN.md` 来自被评测的模型，视为不可信输入）。
- **换行符**：仓库文件是 LF。用脚本改文件时以二进制或 `newline=''` 读写，提交前用 `git ls-files --eol <文件>` 确认仍是 `i/lf`（P3a 在这里踩过坑）。

## Review Focus

1. **`DESIGN.md` 里的恶意或怪异内容**：`<script>`、`<img onerror>`、`javascript:` 链接、未闭合的代码块、超长行。预期：全部按文本显示，不执行、不破坏页面布局。（Task 2 测试 `mdToHtml：HTML 一律转义` 与 `未闭合的代码块`）
2. **旧版本没有统计字段**：在 p2-first 的 v1 上打开作品页。预期：设计说明和帧数据照常显示，统计列显示"此版本没有使用统计"，不报错。（Task 2 测试 `moveRows：没有统计时只给帧数据`；Task 5 浏览器检查）
3. **作品没用过某个招式 / 某招式只有 1 次使用**：预期：没用过的标"没用过"，比例显示"—"而不是 NaN；挥空提示要求样本量足够（≥10 次）才出，避免 1 次挥空就标红。（Task 2 测试）
4. **同名角色**：作品页按作品键找条目，grok a3 与锚点同叫 `silk-fox` 时各自显示自己的统计与设计说明。（Task 1 测试 `统计按作品键分开`）
5. **回放没有对应版本的作品页链接时**（例如拖进来的本地记录，没有 campaign 参数）：帧面板与血量曲线照常工作，不出现指向作品页的链接。（Task 4 浏览器检查）

---

## 文件结构

| 文件 | 职责 |
|---|---|
| `packages/eval/src/publish.ts`（改） | `WorkUsage`、`usageOf`；`BoardWork.usage/cost/defaultBody`；拷 `DESIGN.md` |
| `packages/eval/test/publish.test.ts`（改） | 统计、成本、设计说明的发布测试 |
| `apps/arena/src/md.ts`（新） | `mdToHtml`：安全的 Markdown 子集 |
| `apps/arena/src/work-model.ts`（新） | `moveRows`、`usageSummary`、`opponents`、`workHref` 等纯函数 |
| `apps/arena/test/md.test.ts`、`apps/arena/test/work-model.test.ts`（新） | 纯函数测试 |
| `apps/arena/src/work-ui.ts`（新） | 作品页 DOM |
| `apps/arena/src/board-ui.ts`、`main.ts`、`style.css`（改） | 作品卡链接、`work` 模式、样式 |
| `packages/render/src/replay.ts`（改） | `ReplayPlayer.hp`：每帧双方血量 |
| `packages/render/src/frame-panel.ts`（新，并从 `index.ts` 导出） | `sideRows`、`hpPath` 纯函数 |
| `packages/render/test/replay.test.ts`、`packages/render/test/frame-panel.test.ts` | 测试 |
| `apps/arena/src/replay-ui.ts`、`apps/arena/index.html`（改） | 帧面板、血量曲线 |
| `eval/results/p2-first.json`（v2 条目）、`docs/eval/p2-first.md`、`apps/arena/README.md`、spec §10（改） | 发布与文档 |

---

### Task 1: 发布时汇总使用统计、成本与设计说明

**Files:**
- Modify: `packages/eval/src/publish.ts`
- Test: `packages/eval/test/publish.test.ts`

**Interfaces:**
- Consumes: `SlotStats`、`RoundTelemetry`（`@arena/harness`，已导出）。
- Produces（Task 2、3 依赖）：
  ```ts
  interface WorkUsage { matches: number; rounds: number; slots: Record<string, SlotStats>; damageDealt: number; damageTaken: number; punished: number }
  interface WorkCost { total: number; budget: number; costs: Record<string, number> }
  BoardWork += { usage?: { own: WorkUsage; generic: WorkUsage | null }; cost?: WorkCost | null; defaultBody?: boolean | null }
  usageOf(reps: Replay[]): Map<string, WorkUsage>   // 导出，测试用
  ```
  三个新字段在类型上是可选的：P3b 之前发布的版本（p2-first v1）没有它们。`slots` 的键是招式槽（`5L`、`super` 等）或 `throw`。
- `fighters.json` 的 `files` 现在可能包含 `DESIGN.md`。

- [ ] **Step 1: 写失败的测试**

`packages/eval/test/publish.test.ts`，在 `describe('publishCampaign', ...)` 末尾加：

```ts
  it('使用统计：逐场汇总每件作品的招式使用、伤害与被确反次数；没跑通用 AI 时 generic 为 null', async () => {
    const c = await campaign();
    const board = await boardOf(c);
    for (const w of board.works) {
      const mine = board.matches.own.filter(m => m.p1 === w.key || m.p2 === w.key);
      let uses = 0, dealt = 0, rounds = 0;
      for (const m of mine) {
        const rep = read<{ job: { p1: { key: string } }; record: { telemetry: { sides: { slots: Record<string, { uses: number }>; damageDealt: number }[] }[] } }>(join(c.pub, 'v1', 'own', `${m.index}.json`));
        const side = rep.job.p1.key === w.key ? 0 : 1;
        for (const t of rep.record.telemetry) {
          rounds++;
          dealt += t.sides[side]!.damageDealt;
          for (const s of Object.values(t.sides[side]!.slots)) uses += s.uses;
        }
      }
      const u = w.usage!.own;
      expect(u.matches).toBe(mine.length);
      expect(u.rounds).toBe(rounds);
      expect(u.damageDealt).toBe(dealt);
      expect(Object.values(u.slots).reduce((a, s) => a + s.uses, 0)).toBe(uses);
      expect(w.usage!.generic).toBeNull();
    }
  });

  it('统计按作品键分开：同名角色的两件作品各有自己的统计；两种循环赛各算各的', async () => {
    const c = await campaign(['own', 'generic']);
    const board = await boardOf(c);
    const a = board.works.find(w => w.key === 'A/t/a1')!;
    const b = board.works.find(w => w.key === 'B/t/a1')!;
    expect(a.usage!.own.matches).toBe(board.matches.own.filter(m => m.p1 === a.key || m.p2 === a.key).length);
    expect(b.usage!.own.matches).toBe(board.matches.own.filter(m => m.p1 === b.key || m.p2 === b.key).length);
    expect(a.usage!.generic!.matches).toBe(board.matches.generic!.filter(m => m.p1 === a.key || m.p2 === a.key).length);
  });

  it('成本明细与默认人偶取自报名记录；锚点没有报名记录时为 null', async () => {
    const c = await campaign();
    const f = join(c.root, 'old', 'a1', '.arena', 'attempt.json');
    const a = read<{ submission: Record<string, unknown> }>(f);
    a.submission.cost = { total: 900, budget: 1000, costs: { '5L': 80 } };
    a.submission.defaultBody = false;
    writeFileSync(f, JSON.stringify(a));
    const board = await boardOf(c);
    const w = board.works.find(x => x.key === 'A/t/a1')!;
    expect(w.cost).toEqual({ total: 900, budget: 1000, costs: { '5L': 80 } });
    expect(w.defaultBody).toBe(false);
    expect(board.works.find(x => x.key === 'anchor/anc')!.cost).toBeNull();
  });

  it('DESIGN.md 随作品发布，并列在 fighters.json 的 files 里', async () => {
    const c = await campaign();
    writeFileSync(join(c.a1.sub, 'DESIGN.md'), '# 设计\n诱敌。\n');
    await publish(c);
    const idx = read<{ id: string; files: string[] }[]>(join(c.pub, 'v1', 'fighters.json'));
    expect(idx.find(e => e.id === 'A-t-a1')!.files).toContain('DESIGN.md');
    expect(idx.find(e => e.id === 'B-t-a1')!.files).not.toContain('DESIGN.md');
    expect(readFileSync(join(c.pub, 'v1', 'fighters', 'A-t-a1', 'DESIGN.md'), 'utf8')).toBe('# 设计\n诱敌。\n');
  });
```

（`DESIGN.md` 不在合成夹具的报名文件列表 `FILES` 里，写进去不影响报名哈希。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run packages/eval/test/publish.test.ts`
Expected: FAIL —— `w.usage` 为 `undefined`；`cost` 为 `undefined`；`files` 里没有 `DESIGN.md`。

- [ ] **Step 3: 实现**

`packages/eval/src/publish.ts`：

1. 第 4 行导入改为：
   ```ts
   import { loadPack, resolveBrain, type MatchSummary, type RoundTelemetry, type SlotStats } from '@arena/harness';
   ```
2. 在 `WorkProvenance` 之前加：
   ```ts
   /** 一件作品在一种循环赛里实际怎么打：逐局战报的累计 */
   export interface WorkUsage {
     matches: number; rounds: number;
     /** 键是招式槽（5L、super 等）或 throw */
     slots: Record<string, SlotStats>;
     damageDealt: number; damageTaken: number;
     /** 在收招中被打的次数 */
     punished: number;
   }
   /** 报名时的成本明细 */
   export interface WorkCost { total: number; budget: number; costs: Record<string, number> }
   ```
3. `BoardWork` 里 `prov: WorkProvenance;` 之后加：
   ```ts
     /** P3b 起：两种循环赛里的使用统计；更早发布的版本没有 */
     usage?: { own: WorkUsage; generic: WorkUsage | null };
     /** P3b 起：报名时的成本明细（锚点为 null） */
     cost?: WorkCost | null;
     /** P3b 起：是否用了默认人偶（锚点为 null） */
     defaultBody?: boolean | null;
   ```
4. `Replay` 接口的 `record` 加 `telemetry: RoundTelemetry[]`：
   ```ts
     record: { rules: string; balance: string; delay: number; p1: SideRecord; p2: SideRecord; telemetry: RoundTelemetry[] };
   ```
5. `OPTIONAL_FILES` 改为 `['manifest.json', 'fx.json', 'brain.js', 'DESIGN.md']`。
6. `SubmissionRecord` 改为：
   ```ts
   interface SubmissionRecord { hash?: string; hashVersion?: 1 | 2; builder?: 'local' | 'container'; image?: string | null; imageId?: string | null; cost?: WorkCost | null; defaultBody?: boolean }
   ```
7. 在 `boardMatches` 之前加：
   ```ts
   const emptyUsage = (): WorkUsage => ({ matches: 0, rounds: 0, slots: {}, damageDealt: 0, damageTaken: 0, punished: 0 });

   /** 从回放的逐局战报汇总每件作品实际怎么打（按作品键，不按角色 id） */
   export function usageOf(reps: Replay[]): Map<string, WorkUsage> {
     const out = new Map<string, WorkUsage>();
     for (const r of reps) {
       for (const side of [0, 1] as const) {
         const key = r.job[side === 0 ? 'p1' : 'p2'].key;
         let u = out.get(key);
         if (!u) out.set(key, (u = emptyUsage()));
         u.matches++;
         for (const t of r.record.telemetry) {
           const s = t.sides[side];
           u.rounds++;
           u.damageDealt += s.damageDealt;
           u.damageTaken += s.damageTaken;
           u.punished += s.punished.length;
           for (const [k, v] of Object.entries(s.slots)) {
             if (!v) continue;
             const a = (u.slots[k] ??= { uses: 0, hit: 0, block: 0, whiff: 0, damage: 0 });
             a.uses += v.uses; a.hit += v.hit; a.block += v.block; a.whiff += v.whiff; a.damage += v.damage;
           }
         }
       }
     }
     return out;
   }
   ```
8. `planBoard` 里，在 `const ownWant = want();` 之后加：
   ```ts
     const ownUsage = usageOf(ownReps);
     const genUsage = genReps ? usageOf(genReps) : null;
   ```
   `boardWorks` 的对象里，`prov: {...},` 之后加：
   ```ts
         usage: { own: ownUsage.get(w.key) ?? emptyUsage(), generic: genUsage ? (genUsage.get(w.key) ?? emptyUsage()) : null },
         cost: sub?.cost ?? null,
         defaultBody: sub ? (sub.defaultBody ?? null) : null,
   ```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run packages/eval/test/publish.test.ts`
Expected: PASS（原有 24 个 + 新增 4 个）。

- [ ] **Step 5: 整包测试、类型检查与提交**

Run: `pnpm exec vitest run packages/eval` 和 `pnpm typecheck`
Expected: 全部通过，无类型错误。

```bash
git add packages/eval/src/publish.ts packages/eval/test/publish.test.ts
git ls-files --eol packages/eval/src/publish.ts packages/eval/test/publish.test.ts   # 都应是 i/lf
git commit -m "feat(eval): publish records each work's per-move usage from round telemetry, its submission cost, and ships DESIGN.md"
```

---

### Task 2: 作品页的纯函数：安全 Markdown、招式表、对手表

**Files:**
- Create: `apps/arena/src/md.ts`、`apps/arena/src/work-model.ts`
- Test: `apps/arena/test/md.test.ts`、`apps/arena/test/work-model.test.ts`

**Interfaces:**
- Consumes: `BoardWork`、`WorkUsage`、`WorkCost`、`Board`、`BoardMode`（Task 1，类型）；`moveInfo`（`@arena/ai-runtime`，已有）；`CampaignRef`（`board-model.ts`，已有）；`ALL_SLOTS`（`@arena/spec`）。
- Produces（Task 3 依赖）：
  ```ts
  // md.ts
  mdToHtml(src: string): string
  // work-model.ts
  interface MoveRow { slot: string; block: string; startup: number | null; active: number | null; recovery: number | null; damage: number | null; onHit: number | null; onBlock: number | null; reach: number | null; cost: number | null; uses: number | null; hitRate: number | null; blockRate: number | null; whiffRate: number | null; damageShare: number | null; flags: string[] }
  moveRows(def: CompiledFighter, cost: WorkCost | null | undefined, usage: WorkUsage | null | undefined): MoveRow[]
  usageSummary(u: WorkUsage): { matches: number; rounds: number; dealtPerRound: number | null; takenPerRound: number | null; punishedPerMatch: number | null }
  interface OpponentRow { key: string; name: string; played: number; score: number; rate: number | null; replay: number | null }
  opponents(board: Board, mode: BoardMode, key: string): OpponentRow[]
  workHref(ref: CampaignRef, entry: string, set?: BoardMode): string
  ```

- [ ] **Step 1: 写失败的测试**

`apps/arena/test/md.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { mdToHtml } from '../src/md';

describe('mdToHtml', () => {
  it('标题、段落、列表、粗体、行内代码', () => {
    const h = mdToHtml('# 标题\n\n一段**重点**和 `code`。\n\n- 甲\n- 乙\n\n1. 一\n2. 二');
    expect(h).toContain('<h3>标题</h3>');
    expect(h).toContain('<p>一段<b>重点</b>和 <code>code</code>。</p>');
    expect(h).toContain('<ul><li>甲</li><li>乙</li></ul>');
    expect(h).toContain('<ol><li>一</li><li>二</li></ol>');
  });
  it('代码块原样保留（转义后），不解析其中的 Markdown', () => {
    const h = mdToHtml('```\na **b** <c>\n```');
    expect(h).toBe('<pre><code>a **b** &lt;c&gt;</code></pre>');
  });
  it('未闭合的代码块：吃到文末，不报错', () => {
    expect(mdToHtml('```js\nx = 1')).toBe('<pre><code>x = 1</code></pre>');
  });
  it('表格：跳过分隔行，表头用 th', () => {
    const h = mdToHtml('| 招式 | 用途 |\n|---|---|\n| 5L | 试探 |');
    expect(h).toBe('<table><tr><th>招式</th><th>用途</th></tr><tr><td>5L</td><td>试探</td></tr></table>');
  });
  it('HTML 一律转义：script、事件属性、javascript: 链接都按文本显示', () => {
    const h = mdToHtml('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[点我](javascript:alert(1))');
    expect(h).not.toMatch(/<script|<img|<a /);
    expect(h).toContain('&lt;script&gt;');
    expect(h).toContain('[点我](javascript:alert(1))');
  });
  it('粗体标记里的转义字符不会拼出标签', () => {
    expect(mdToHtml('**<b>**')).toBe('<p><b>&lt;b&gt;</b></p>');
  });
});
```

`apps/arena/test/work-model.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import type { Board, BoardMatch, BoardWork, WorkUsage } from '@arena/eval';
import { makeTestFighter } from '@arena/spec/testing';
import { moveRows, opponents, usageSummary, workHref } from '../src/work-model';

const def = makeTestFighter('t');
const slots = Object.keys(def.moves);
const usage = (s: WorkUsage['slots']): WorkUsage => ({ matches: 4, rounds: 10, slots: s, damageDealt: 3000, damageTaken: 2000, punished: 6 });

describe('moveRows', () => {
  it('没有统计时只给帧数据与成本，统计列为 null，最后一行是投', () => {
    const rows = moveRows(def, { total: 500, budget: 1000, costs: { [slots[0]!]: 70 } }, null);
    expect(rows.map(r => r.slot)).toEqual([...slots, 'throw']);
    const first = rows[0]!;
    expect(first.startup).toBe(def.moves[slots[0] as never]!.startup);
    expect(first.cost).toBe(70);
    expect(first.uses).toBeNull();
    expect(first.flags).toEqual([]);
    expect(rows.at(-1)).toMatchObject({ slot: 'throw', startup: null, cost: null });
  });
  it('比例按使用次数算；伤害占比按全部招式的总伤害算；没用过的标"没用过"、比例为 null', () => {
    const [a, b] = slots as [string, string];
    const rows = moveRows(def, null, usage({ [a]: { uses: 20, hit: 10, block: 2, whiff: 8, damage: 600 }, [b]: { uses: 0, hit: 0, block: 0, whiff: 0, damage: 0 }, throw: { uses: 5, hit: 5, block: 0, whiff: 0, damage: 400 } }));
    const ra = rows.find(r => r.slot === a)!;
    expect(ra).toMatchObject({ uses: 20, hitRate: 0.5, blockRate: 0.1, whiffRate: 0.4, damageShare: 0.6 });
    expect(ra.flags).toEqual(['常挥空', '主要伤害来源']);
    expect(rows.find(r => r.slot === b)).toMatchObject({ uses: 0, hitRate: null, whiffRate: null, flags: ['没用过'] });
    expect(rows.find(r => r.slot === 'throw')).toMatchObject({ uses: 5, hitRate: 1, damageShare: 0.4 });
    const c = rows.find(r => r.slot === slots[2]);
    if (c) expect(c.flags).toEqual(['没用过']);
  });
  it('样本太少（<10 次）时不标"常挥空"', () => {
    const [a] = slots as [string];
    const rows = moveRows(def, null, usage({ [a]: { uses: 2, hit: 0, block: 0, whiff: 2, damage: 0 } }));
    expect(rows.find(r => r.slot === a)!.flags).toEqual([]);
  });
});

describe('usageSummary', () => {
  it('每局伤害、每场被确反；没有对局时为 null', () => {
    expect(usageSummary(usage({}))).toEqual({ matches: 4, rounds: 10, dealtPerRound: 300, takenPerRound: 200, punishedPerMatch: 1.5 });
    expect(usageSummary({ matches: 0, rounds: 0, slots: {}, damageDealt: 0, damageTaken: 0, punished: 0 })).toMatchObject({ dealtPerRound: null, punishedPerMatch: null });
  });
});

describe('opponents', () => {
  const w = (key: string, name: string) => ({ key, name } as BoardWork);
  const m = (index: number, p1: string, p2: string, winner: 0 | 1 | null): BoardMatch => ({ index, p1, p2, winner, reason: 'match', wins: [0, 0], frames: 1, startX: 1500, seed: index });
  const board = {
    works: [w('A', '甲'), w('B', '乙'), w('C', '丙')],
    matches: { own: [m(0, 'A', 'B', 0), m(1, 'B', 'A', 0), m(2, 'A', 'C', null), m(3, 'C', 'A', 1)], generic: null },
  } as unknown as Board;
  it('逐个对手：两边都算的得分率；样例回放优先挑输掉的那场；按得分率从低到高', () => {
    expect(opponents(board, 'own', 'A')).toEqual([
      { key: 'B', name: '乙', played: 2, score: 1, rate: 0.5, replay: 1 },
      { key: 'C', name: '丙', played: 2, score: 1.5, rate: 0.75, replay: 2 },
    ]);
  });
  it('该模式没有对局：返回空', () => {
    expect(opponents(board, 'generic', 'A')).toEqual([]);
  });
});

describe('workHref', () => {
  it('钉住版本与作品条目', () => {
    expect(Object.fromEntries(new URLSearchParams(workHref({ name: 'p2-first', v: 2 }, 'A-t-a1').slice(1)))).toEqual({ mode: 'work', campaign: 'p2-first', v: '2', entry: 'A-t-a1' });
    expect(new URLSearchParams(workHref({ name: 'c', v: 1 }, 'e', 'generic').slice(1)).get('set')).toBe('generic');
  });
});
```

（`opponents` 第一个用例：A 对 B 两场，A 当 P1 赢一场、当 P2 输一场 → 得分 1 / 2 场；样例回放挑输的那场（index 1）。A 对 C：平一场、当 P2 赢一场（winner 1 = P2 = A）→ 1.5 / 2；没有输的场，样例取第一场（index 2）。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run apps/arena/test/md.test.ts apps/arena/test/work-model.test.ts`
Expected: FAIL —— 找不到 `../src/md`、`../src/work-model`。

- [ ] **Step 3: 实现**

`apps/arena/src/md.ts`：

```ts
/**
 * 设计说明用的 Markdown 子集：标题、段落、无序 / 有序列表、代码块、表格、粗体、行内代码。
 * DESIGN.md 来自被评测的模型，视为不可信输入：整段先转义，再只生成固定的几种标签；不支持链接和图片（按原文显示）。
 */
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`).replace(/&#60;/g, '&lt;').replace(/&#62;/g, '&gt;');

function inline(s: string): string {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
const isSep = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

export function mdToHtml(src: string): string {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (/^```/.test(line)) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i]!)) body.push(lines[i++]!);
      i++;
      out.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`);
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const level = Math.min(6, h[1]!.length + 2);
      out.push(`<h${level}>${inline(h[2]!)}</h${level}>`);
      i++;
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const rows: string[][] = [];
      let head = true;
      const html: string[] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i]!)) {
        if (!isSep(lines[i]!)) rows.push(cells(lines[i]!));
        i++;
      }
      for (const r of rows) {
        const tag = head ? 'th' : 'td';
        html.push(`<tr>${r.map(c => `<${tag}>${inline(c)}</${tag}>`).join('')}</tr>`);
        head = false;
      }
      out.push(`<table>${html.join('')}</table>`);
      continue;
    }
    if (/^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const re = ordered ? /^\s*\d+\.\s+/ : /^\s*[-*]\s+/;
      const items: string[] = [];
      while (i < lines.length && re.test(lines[i]!)) items.push(`<li>${inline(lines[i++]!.replace(re, ''))}</li>`);
      out.push(ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(```|#{1,6}\s|\s*\||\s*[-*]\s+|\s*\d+\.\s+)/.test(lines[i]!)) para.push(lines[i++]!);
    out.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return out.join('');
}
```

注意 `esc` 把 `<`、`>` 输出为 `&lt;`、`&gt;`（测试按这个写），其余危险字符用数字实体。

`apps/arena/src/work-model.ts`：

```ts
import { moveInfo } from '@arena/ai-runtime';
import type { Board, BoardMode, WorkCost, WorkUsage } from '@arena/eval';
import type { CompiledFighter, CompiledMove, Slot } from '@arena/spec';
import { ALL_SLOTS } from '@arena/spec';
import type { CampaignRef } from './board-model';

export interface MoveRow {
  slot: string; block: string;
  startup: number | null; active: number | null; recovery: number | null;
  damage: number | null; onHit: number | null; onBlock: number | null; reach: number | null;
  cost: number | null;
  uses: number | null; hitRate: number | null; blockRate: number | null; whiffRate: number | null; damageShare: number | null;
  flags: string[];
}

/** 挥空提示需要的最少使用次数 */
const MIN_SAMPLE = 10;
const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

/** 招式表：帧数据（moveInfo 同口径）+ 报名成本 + 实际使用统计；最后一行是公共的投 */
export function moveRows(def: CompiledFighter, cost: WorkCost | null | undefined, usage: WorkUsage | null | undefined): MoveRow[] {
  const total = usage ? Object.values(usage.slots).reduce((a, s) => a + s.damage, 0) : 0;
  const stats = (key: string) => {
    if (!usage) return { uses: null, hitRate: null, blockRate: null, whiffRate: null, damageShare: null, flags: [] as string[] };
    const s = usage.slots[key] ?? { uses: 0, hit: 0, block: 0, whiff: 0, damage: 0 };
    const whiffRate = ratio(s.whiff, s.uses);
    const damageShare = ratio(s.damage, total);
    const flags: string[] = [];
    if (s.uses === 0) flags.push('没用过');
    if (whiffRate !== null && s.uses >= MIN_SAMPLE && whiffRate >= 0.4) flags.push('常挥空');
    if (damageShare !== null && damageShare >= 0.4) flags.push('主要伤害来源');
    return { uses: s.uses, hitRate: ratio(s.hit, s.uses), blockRate: ratio(s.block, s.uses), whiffRate, damageShare, flags };
  };
  const rows: MoveRow[] = ALL_SLOTS.filter(s => def.moves[s]).map(s => {
    const i = moveInfo(def.moves[s] as CompiledMove);
    return {
      slot: s, block: i.block, startup: i.startup, active: i.active, recovery: i.recovery,
      damage: i.damage, onHit: i.onHit, onBlock: i.onBlock, reach: i.reach,
      cost: cost?.costs[s] ?? null, ...stats(s),
    };
  });
  rows.push({ slot: 'throw', block: 'throw', startup: null, active: null, recovery: null, damage: null, onHit: null, onBlock: null, reach: null, cost: null, ...stats('throw') });
  return rows;
}

export function usageSummary(u: WorkUsage) {
  return {
    matches: u.matches, rounds: u.rounds,
    dealtPerRound: ratio(u.damageDealt, u.rounds), takenPerRound: ratio(u.damageTaken, u.rounds),
    punishedPerMatch: ratio(u.punished, u.matches),
  };
}

export interface OpponentRow { key: string; name: string; played: number; score: number; rate: number | null; replay: number | null }

/** 逐个对手的战绩（两边都算，胜 1、平 0.5）；样例回放优先挑输掉的一场；按得分率从低到高 */
export function opponents(board: Board, mode: BoardMode, key: string): OpponentRow[] {
  const ms = (mode === 'own' ? board.matches.own : board.matches.generic) ?? [];
  const by = new Map<string, { played: number; score: number; loss: number | null; first: number }>();
  for (const m of [...ms].sort((a, b) => a.index - b.index)) {
    const side = m.p1 === key ? 0 : m.p2 === key ? 1 : -1;
    if (side < 0) continue;
    const opp = side === 0 ? m.p2 : m.p1;
    const r = by.get(opp) ?? { played: 0, score: 0, loss: null, first: m.index };
    r.played++;
    if (m.winner === null) r.score += 0.5;
    else if (m.winner === side) r.score += 1;
    else if (r.loss === null) r.loss = m.index;
    by.set(opp, r);
  }
  return [...by].map(([k, r]) => ({
    key: k, name: board.works.find(w => w.key === k)?.name ?? k,
    played: r.played, score: r.score, rate: ratio(r.score, r.played), replay: r.loss ?? r.first,
  })).sort((a, b) => (a.rate ?? 0) - (b.rate ?? 0) || a.key.localeCompare(b.key));
}

export const workHref = (r: CampaignRef, entry: string, set?: BoardMode) =>
  `?${new URLSearchParams({ mode: 'work', campaign: r.name, v: String(r.v), entry, ...(set ? { set } : {}) })}`;
```

（`Slot` 类型导入如果没用到就删掉，保持 `pnpm typecheck` 干净。`ALL_SLOTS` 若不是从 `@arena/spec` 根导出，改从它实际导出的位置导入。）

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run apps/arena/test/md.test.ts apps/arena/test/work-model.test.ts`
Expected: PASS。如果 `makeTestFighter` 的招式少于 3 个，`moveRows` 第二个用例里 `slots[2]` 那条断言会被 `if` 跳过——这是有意的，不要改成强制断言。

- [ ] **Step 5: 类型检查与提交**

Run: `pnpm typecheck`
Expected: 无错误。

```bash
git add apps/arena/src/md.ts apps/arena/src/work-model.ts apps/arena/test/md.test.ts apps/arena/test/work-model.test.ts
git commit -m "feat(arena): safe markdown subset for design notes, and pure helpers for the work page (move table, usage summary, opponents)"
```

---

### Task 3: 作品页

**Files:**
- Create: `apps/arena/src/work-ui.ts`
- Modify: `apps/arena/src/main.ts`、`apps/arena/src/board-ui.ts`（`cards`）、`apps/arena/src/style.css`
- Test: 浏览器检查（Task 5）；本任务只做类型检查与单测回归

**Interfaces:**
- Consumes: `mdToHtml`、`moveRows`、`usageSummary`、`opponents`、`workHref`（Task 2）；`campaignVersions`、`pickVersion`、`loadBoard`、`campaignIndex`、`fighterBase`、`loadFighter`（`load.ts`，已有）；`boardHref`、`replayHref`、`previewHref`、`pct`（`board-model.ts`，已有）。
- Produces: `startWork(q: URLSearchParams): Promise<void>`。页面渲染在已有的 `#board` 容器里（复用排名页的样式），`document.body.dataset.mode = 'work'`。

- [ ] **Step 1: 实现 `apps/arena/src/work-ui.ts`**

```ts
import type { BoardMode, BoardWork } from '@arena/eval';
import { boardHref, pct, previewHref, replayHref, type CampaignRef } from './board-model';
import { campaignIndex, campaignVersions, fighterBase, loadBoard, loadFighter, pickVersion } from './load';
import { mdToHtml } from './md';
import { moveRows, opponents, usageSummary, workHref, type MoveRow } from './work-model';

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = (x: number | null, d = 0) => (x === null ? '—' : x.toFixed(d));
const signed = (x: number | null) => (x === null ? '—' : `${x >= 0 ? '+' : ''}${x}`);

function moveTable(rows: MoveRow[], hasUsage: boolean): string {
  const head = `<tr><th>招式</th><th>积木</th><th>前摇</th><th>生效</th><th>收招</th><th>伤害</th><th>命中优势</th><th>被防优势</th><th>射程</th><th>成本</th>${
    hasUsage ? '<th>使用</th><th>命中</th><th>被挡</th><th>挥空</th><th>伤害占比</th><th></th>' : ''}</tr>`;
  const body = rows.map(r => `<tr class="${r.flags.includes('没用过') ? 'unused' : ''}"><td>${esc(r.slot)}</td><td>${esc(r.block)}</td><td>${num(r.startup)}</td><td>${num(r.active)}</td><td>${num(r.recovery)}</td><td>${num(r.damage)}</td><td>${signed(r.onHit)}</td><td>${signed(r.onBlock)}</td><td>${num(r.reach)}</td><td>${num(r.cost)}</td>${
    hasUsage ? `<td>${num(r.uses)}</td><td>${pct(r.hitRate)}</td><td>${pct(r.blockRate)}</td><td>${pct(r.whiffRate)}</td><td>${pct(r.damageShare)}</td><td>${r.flags.map(f => `<span class="flag">${esc(f)}</span>`).join('')}</td>` : ''}</tr>`).join('');
  return `<table class="moves">${head}${body}</table>`;
}

export async function startWork(q: URLSearchParams): Promise<void> {
  document.body.dataset.mode = 'work';
  const root = document.getElementById('board')!;
  root.hidden = false;
  const name = q.get('campaign');
  const entry = q.get('entry');
  if (!name || !entry) throw new Error('作品页需要 campaign 和 entry 参数');
  const versions = await campaignVersions(name);
  const ref: CampaignRef = { name, v: pickVersion(versions, q.get('v')) };
  const [board, index] = await Promise.all([loadBoard(ref), campaignIndex(ref)]);
  const w: BoardWork | undefined = board.works.find(x => x.entryId === entry);
  const e = index.find(x => x.id === entry);
  if (!w || !e) throw new Error(`战役 ${name} v${ref.v} 里没有作品 "${entry}"`);
  const set: BoardMode = q.get('set') === 'generic' ? 'generic' : 'own';
  const fighter = await loadFighter(e);
  const design = e.files.includes('DESIGN.md') ? await (await fetch(fighterBase(e) + 'DESIGN.md')).text() : null;
  const usage = w.usage ? (set === 'own' ? w.usage.own : w.usage.generic) : null;
  const rows = moveRows(fighter.def, w.cost, usage);
  const tab = (s: BoardMode, label: string) => `<a class="${s === set ? 'cur' : ''}" href="${workHref(ref, entry, s)}">${label}</a>`;
  const sum = usage ? usageSummary(usage) : null;
  const opp = opponents(board, set, w.key);
  const score = set === 'own' ? w.own : w.generic;

  root.innerHTML = `<p><a href="${boardHref(ref, set)}">← 返回 ${esc(board.name)} v${ref.v} 排名</a></p>
    <h1>${esc(w.name)}</h1>
    <div class="work-meta">
      <span>${esc(w.key)}</span>
      <span>${w.kind === 'anchor' ? '锚点' : `${esc(w.contestant ?? '')} · 第 ${w.attempt} 次`}</span>
      ${w.author ? `<span>${esc(w.author.model)} / ${esc(w.author.host)}</span>` : ''}
      <span>得分率 <b>${pct(score?.rate)}</b></span>
      ${w.cost ? `<span>成本 ${w.cost.total} / ${w.cost.budget}</span>` : ''}
      ${w.defaultBody ? '<span class="flag">默认人偶</span>' : ''}
      <span>看外形：${['side', 'front', 'back'].map(v => `<a href="${previewHref(ref, entry).replace('view=side', `view=${v}`)}">${{ side: '侧面', front: '正面', back: '背面' }[v]}</a>`).join(' · ')}</span>
    </div>
    <div class="tabs">${tab('own', '自带 AI')}${tab('generic', '通用 AI')}</div>
    <div class="work-cols">
      <section class="design"><h2>设计说明</h2>${design === null ? '<p class="note">没有提交设计说明（DESIGN.md）。</p>' : mdToHtml(design)}</section>
      <section class="actual"><h2>实际打法</h2>
        ${sum ? `<p>${sum.matches} 场、${sum.rounds} 局；每局造成伤害 ${num(sum.dealtPerRound)}、承受 ${num(sum.takenPerRound)}；每场在收招中被打 ${num(sum.punishedPerMatch, 1)} 次。</p>`
          : `<p class="note">${w.usage ? '通用 AI 循环赛未运行。' : '此版本（P3b 之前发布）没有使用统计，只显示帧数据。'}</p>`}
        ${moveTable(rows, !!usage)}
        <p class="note">帧数优势按第一个生效帧命中 / 被防计算（与 AI 读到的招式表同口径）；"常挥空"要求至少 ${10} 次使用、挥空率 ≥ 40%。</p>
      </section>
    </div>
    <h2>对手</h2>
    ${opp.length ? `<table><tr><th>对手</th><th>场数</th><th>得分</th><th>得分率</th><th></th></tr>${opp.map(o => `<tr><td>${esc(o.name)}</td><td>${o.played}</td><td>${o.score}</td><td>${pct(o.rate)}</td><td>${o.replay === null ? '' : `<a href="${replayHref(ref, set, o.replay)}">看一场</a>`}</td></tr>`).join('')}</table><p class="note">"看一场"优先打开输掉的那场。</p>` : '<p>该模式没有对局。</p>'}`;
}
```

- [ ] **Step 2: 接到 `main.ts` 和排名页**

`apps/arena/src/main.ts`：
- 导入加 `import { startWork } from './work-ui';`
- `if (mode === 'board') return startBoard(q);` 之后加 `if (mode === 'work') return startWork(q);`
- 未知模式的报错文字里加上 `work`：`可用 local、cpu、watch、replay、preview、board、work`。

`apps/arena/src/board-ui.ts`：
- 导入加 `import { workHref } from './work-model';`
- `cards()` 里 `<a href="${previewHref(ref, w.entryId)}">看外形</a>` 改为：
  ```ts
      <a href="${workHref(ref, w.entryId, set)}">作品页</a> · <a href="${previewHref(ref, w.entryId)}">看外形</a>
  ```

`apps/arena/src/style.css` 末尾加：

```css
#board .work-meta { display: flex; flex-wrap: wrap; gap: 6px 18px; color: #aaa; margin: 0 0 10px; }
#board .work-cols { display: grid; grid-template-columns: minmax(280px, 2fr) 3fr; gap: 24px; align-items: start; }
#board .design { background: #1a1a1a; padding: 4px 16px 12px; border-radius: 6px; overflow-wrap: anywhere; }
#board .design pre { white-space: pre-wrap; background: #111; padding: 8px; }
#board .design table td, #board .design table th { font-size: 13px; }
#board .moves td, #board .moves th { padding: 3px 6px; font-variant-numeric: tabular-nums; }
#board .moves tr.unused td { color: #777; }
#board .flag { display: inline-block; background: #4a3a12; color: #f3d98b; border-radius: 3px; padding: 0 5px; margin-right: 4px; font-size: 12px; }
@media (max-width: 900px) { #board .work-cols { grid-template-columns: 1fr; } }
```

- [ ] **Step 3: 类型检查与单测回归**

Run: `pnpm typecheck` 和 `pnpm exec vitest run apps/arena`
Expected: 无错误，全部通过。

- [ ] **Step 4: 提交**

```bash
git add apps/arena/src/work-ui.ts apps/arena/src/main.ts apps/arena/src/board-ui.ts apps/arena/src/style.css
git ls-files --eol apps/arena/src/work-ui.ts apps/arena/src/board-ui.ts apps/arena/src/main.ts apps/arena/src/style.css   # 都应是 i/lf
git commit -m "feat(arena): work page puts DESIGN.md beside frame data, cost and actual per-move usage, with per-opponent records"
```

---

### Task 4: 回放的帧面板与血量曲线

**Files:**
- Modify: `packages/render/src/replay.ts`（构造函数第 17–37 行）
- Create: `packages/render/src/frame-panel.ts`；在 `packages/render/src/index.ts` 加 `export * from './frame-panel';`
- Test: `packages/render/test/replay.test.ts`、`packages/render/test/frame-panel.test.ts`
- Modify: `apps/arena/index.html`（`#replay` 块）、`apps/arena/src/replay-ui.ts`、`apps/arena/src/style.css`

**Interfaces:**
- Produces:
  ```ts
  ReplayPlayer.hp: [number, number][]   // hp[i] = 第 i+1 帧之后双方血量；长度 = length
  ReplayPlayer.roundEnds: number[]      // 每局结束的帧号（timeline 里 round_end 事件的 frame）
  sideRows(w: World): [string, string]  // 双方当前状态的一行说明
  hpPath(hp: readonly [number, number][], side: 0 | 1, width: number, height: number, max?: number): string  // SVG path 的 d
  ```

- [ ] **Step 1: 写失败的测试**

`packages/render/test/replay.test.ts`，在 `describe` 里加：

```ts
  it('记下每帧双方血量与每局结束的帧号', () => {
    const p = new ReplayPlayer(A, B, replay);
    expect(p.hp).toHaveLength(p.length);
    p.seek(p.length);
    expect(p.hp.at(-1)).toEqual([p.w.fighters[0].hp, p.w.fighters[1].hp]);
    p.seek(1);
    expect(p.hp[0]).toEqual([p.w.fighters[0].hp, p.w.fighters[1].hp]);
    expect(p.roundEnds).toEqual(p.timeline.filter(t => t.event.type === 'round_end').map(t => t.frame));
  });
```

`packages/render/test/frame-panel.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { createWorld } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { hpPath, sideRows } from '../src/frame-panel';

const A = makeTestFighter('a');
const B = makeTestFighter('b');

describe('sideRows', () => {
  it('没出招时写状态、血量与能量', () => {
    const w = createWorld(A, B, { startX: 1500 });
    const [p1, p2] = sideRows(w);
    expect(p1).toMatch(/^P1 /);
    expect(p1).toContain(`血 ${w.fighters[0].hp}`);
    expect(p2).toMatch(/^P2 /);
  });
  it('出招时写招式、阶段与阶段内第几帧、帧数优势', () => {
    const w = createWorld(A, B, { startX: 1500 });
    const slot = Object.keys(A.moves)[0] as keyof typeof A.moves;
    const m = A.moves[slot]!;
    const f = w.fighters[0] as unknown as { mode: string; move: string; mf: number };
    f.mode = 'attack'; f.move = slot; f.mf = m.startup + 1;
    const [p1] = sideRows(w);
    expect(p1).toContain(`${slot} 生效 1/${m.active}`);
    expect(p1).toContain(`前摇 ${m.startup} · 生效 ${m.active} · 收招 ${m.recovery}`);
    expect(p1).toContain(`被防 ${m.blockstun - m.active - m.recovery >= 0 ? '+' : ''}${m.blockstun - m.active - m.recovery}`);
  });
});

describe('hpPath', () => {
  it('从左到右、满血在顶部、空血在底部', () => {
    expect(hpPath([[1000, 1000], [500, 1000], [0, 1000]], 0, 200, 100, 1000)).toBe('M0,0 L100,50 L200,100');
  });
  it('点太多时抽样，路径点数不超过宽度 + 1，且保留最后一帧', () => {
    const hp = Array.from({ length: 5000 }, (_, i) => [1000 - (i % 1000), 1000] as [number, number]);
    const d = hpPath(hp, 0, 300, 50, 1000);
    expect(d.split(' ').length).toBeLessThanOrEqual(301);
    expect(d.endsWith(`L300,${(50 * (1 - hp.at(-1)![0] / 1000)).toFixed(1).replace(/\.0$/, '')}`)).toBe(true);
  });
  it('没有数据：空字符串', () => {
    expect(hpPath([], 0, 100, 10)).toBe('');
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run packages/render/test/replay.test.ts packages/render/test/frame-panel.test.ts`
Expected: FAIL —— `p.hp` 为 `undefined`；找不到 `../src/frame-panel`。

- [ ] **Step 3: 实现**

`packages/render/src/replay.ts`：
- 类字段 `readonly timeline: TimelineEntry[] = [];` 之后加：
  ```ts
  /** hp[i] = 第 i+1 帧之后双方血量（画血量曲线用） */
  readonly hp: [number, number][] = [];
  /** 每局结束的帧号 */
  readonly roundEnds: number[] = [];
  ```
- 构造函数循环里，`for (const e of w.events) this.timeline.push({ frame: i + 1, event: e });` 改为：
  ```ts
      for (const e of w.events) {
        this.timeline.push({ frame: i + 1, event: e });
        if (e.type === 'round_end') this.roundEnds.push(i + 1);
      }
      this.hp.push([w.fighters[0].hp, w.fighters[1].hp]);
  ```

`packages/render/src/frame-panel.ts`：

```ts
import { moveOf, RULES, type World } from '@arena/sim';
import { frameAdvantage } from '@arena/spec';

const signed = (x: number) => `${x >= 0 ? '+' : ''}${x}`;

/** 双方当前状态的一行说明：招式、阶段与阶段内第几帧、帧数据、血量与能量 */
export function sideRows(w: World): [string, string] {
  return w.fighters.map((f, i) => {
    const tail = `血 ${f.hp} · 能量 ${f.meter}`;
    const m = f.mode === 'attack' ? moveOf(f) : null;
    if (!m || !f.move) return `P${i + 1} ${f.mode} · ${tail}`;
    const phase = f.mf <= m.startup ? ['前摇', f.mf, m.startup]
      : f.mf <= m.startup + m.active ? ['生效', f.mf - m.startup, m.active]
      : ['收招', f.mf - m.startup - m.active, m.recovery];
    return `P${i + 1} ${f.move} ${phase[0]} ${phase[1]}/${phase[2]}（前摇 ${m.startup} · 生效 ${m.active} · 收招 ${m.recovery}；命中 ${signed(frameAdvantage(m.hitstun, m))} · 被防 ${signed(frameAdvantage(m.blockstun, m))}）· ${tail}`;
  }) as [string, string];
}

const fmt = (x: number) => (Math.round(x * 10) / 10).toString();

/** 血量曲线的 SVG path：x 从 0 到 width 对应第 1 帧到最后一帧；y = 0 是满血。点数超过 width 时按列抽样，并保留最后一帧 */
export function hpPath(hp: readonly [number, number][], side: 0 | 1, width: number, height: number, max = RULES.hp): string {
  const n = hp.length;
  if (!n) return '';
  const cols = Math.min(n, width + 1);
  const pts: string[] = [];
  for (let c = 0; c < cols; c++) {
    const i = cols === 1 ? 0 : Math.round((c * (n - 1)) / (cols - 1));
    const x = cols === 1 ? 0 : (c * width) / (cols - 1);
    const y = height * (1 - hp[i]![side] / max);
    pts.push(`${c ? 'L' : 'M'}${fmt(x)},${fmt(y)}`);
  }
  return pts.join(' ');
}
```

（如果 `RULES.hp` 不是满血值的字段名，查 `packages/sim/src/rules.ts` 里 `hp: 1000` 所在的路径并照用；`frameAdvantage` 已从 `@arena/spec` 导出。）

`packages/render/src/index.ts` 末尾加 `export * from './frame-panel';`

`apps/arena/index.html`，在 `#replay` 里 `<div id="explain"></div>` 之前加：

```html
    <pre id="frame-panel"></pre>
    <svg id="hp-curve" viewBox="0 0 600 60" preserveAspectRatio="none"></svg>
```

`apps/arena/src/replay-ui.ts`：
- 从 `@arena/render` 的导入里加 `hpPath, sideRows`。
- `refreshPanel` 函数体开头加一行：
  ```ts
    if (player) $('frame-panel').textContent = sideRows(player.w).join('\n');
  ```
  并在函数末尾更新曲线上的当前位置标记：
  ```ts
    const cur = document.getElementById('hp-cur');
    if (player && cur) { const x = (600 * player.pos) / Math.max(1, player.length); cur.setAttribute('x1', String(x)); cur.setAttribute('x2', String(x)); }
  ```
- `load()` 里，构造 `player` 之后（时间线填好之后）加：
  ```ts
    const svg = $('hp-curve');
    const W = 600, H = 60;
    svg.innerHTML = `${player.roundEnds.map(f => `<line class="round" x1="${(W * f) / player!.length}" x2="${(W * f) / player!.length}" y1="0" y2="${H}"/>`).join('')}
      <path class="p1" d="${hpPath(player.hp, 0, W, H)}"/><path class="p2" d="${hpPath(player.hp, 1, W, H)}"/>
      <line id="hp-cur" x1="0" x2="0" y1="0" y2="${H}"/>`;
    svg.onclick = ev => {
      const r = svg.getBoundingClientRect();
      seek(Math.round(((ev.clientX - r.left) / r.width) * player!.length));
    };
  ```
  （`seek` 是 `replay-ui.ts` 里已有的跳帧函数；`$` 是已有的按 id 取元素的助手。如果 `refreshPanel` 在 `seek` 里已被调用，不要重复调用。）

`apps/arena/src/style.css` 末尾加：

```css
#frame-panel { margin: 4px 0; font: 12px/1.5 ui-monospace, monospace; color: #ccc; white-space: pre-wrap; }
#hp-curve { width: 100%; height: 60px; background: #151515; cursor: pointer; display: block; }
#hp-curve path { fill: none; stroke-width: 1.5; vector-effect: non-scaling-stroke; }
#hp-curve path.p1 { stroke: #e66; }
#hp-curve path.p2 { stroke: #6ae; }
#hp-curve line.round { stroke: #555; stroke-dasharray: 2 2; vector-effect: non-scaling-stroke; }
#hp-curve #hp-cur { stroke: #fff; vector-effect: non-scaling-stroke; }
```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run packages/render apps/arena` 和 `pnpm typecheck`
Expected: 全部通过，无类型错误。`hpPath` 第二个用例里尾点的 y 格式化如果与实现的 `fmt` 有出入（例如 `50` vs `50.0`），以实现为准修正测试的期望字符串，不要改 `fmt`。

- [ ] **Step 5: 提交**

```bash
git add packages/render/src/replay.ts packages/render/src/frame-panel.ts packages/render/src/index.ts packages/render/test/replay.test.ts packages/render/test/frame-panel.test.ts apps/arena/index.html apps/arena/src/replay-ui.ts apps/arena/src/style.css
git ls-files --eol packages/render/src/replay.ts packages/render/src/frame-panel.ts apps/arena/src/replay-ui.ts   # 都应是 i/lf
git commit -m "feat(render): replay keeps per-frame HP and round ends; the replay page shows an always-on frame panel and a clickable HP curve"
```

---

### Task 5: 发布 p2-first v2、浏览器检查、文档

**Files:**
- Modify: `eval/results/p2-first.json`（publish 追加 v2）
- Modify: `docs/eval/p2-first.md`（"版本与溯源"一节）、`apps/arena/README.md`、`docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§10 P3 段落）
- 会话的 `.claude/launch.json`：加 worktree 的预览配置，检查完删掉

- [ ] **Step 1: 把 p2-first 的数据拷进 worktree 并发布**

```bash
mkdir -p runs/campaigns
cp -r /e/fightinggame/runs/campaigns/p2-first runs/campaigns/
diff -rq /e/fightinggame/runs/campaigns/p2-first runs/campaigns/p2-first && echo same
pnpm eval publish eval/campaigns/p2-first.json
```

Expected：
- 第一次发布：worktree 的 `public/` 是空的，账本里有 v1，但 board 内容变了（多了统计字段），赛果 id 与 v1 不同 → 打印 `新版本 v2`。
  - **注意**：worktree 里没有 v1 目录，v2 发布后页面上只能看到 v2。为了检查旧版本兼容，再按账本重建 v1：见 Step 2。
- 账本 `eval/results/p2-first.json` 有 v1、v2 两条；两条的 `tournament.own.replayDigest`、`tournament.generic.replayDigest` 相同（对局没变）。

- [ ] **Step 2: 重建 v1 用于兼容检查**

v1 是用 P3a 的代码发布的，当前代码算出的 board 不同，不能直接"按账本重新生成"。从主检出拷 v1 的目录过来（主检出的 `public/` 里有 P3a 发布的 v1），并把它加进 worktree 的 `versions.json`：

```bash
cp -r /e/fightinggame/apps/arena/public/campaigns/p2-first/v1 apps/arena/public/campaigns/p2-first/
node -e "const fs=require('fs');const f='apps/arena/public/campaigns/p2-first/versions.json';const v=JSON.parse(fs.readFileSync(f,'utf8'));const m=JSON.parse(fs.readFileSync('/e/fightinggame/apps/arena/public/campaigns/p2-first/versions.json','utf8'));const all=[...m.filter(e=>e.v===1),...v.filter(e=>e.v!==1)].sort((a,b)=>a.v-b.v);fs.writeFileSync(f,JSON.stringify(all))"
pnpm eval publish eval/campaigns/p2-first.json
```

Expected: 最后一条命令打印 `赛果没有变化，仍是 v2`（P3a 的一致性检查认可 v1 目录、清单、账本三处 id 一致）。

- [ ] **Step 3: 浏览器检查**

在会话的 `.claude/launch.json` 加一条指向 worktree 的配置（`pnpm -C <worktree> --filter @arena/app dev`，端口 5190；先确认主检出的 arena 服务没在跑）。`preview_start` 打开后逐项检查：

1. `?mode=board&campaign=p2-first`（v2）：每张作品卡有"作品页"链接，链接带 `v=2`。
2. 打开 deepseek a1（诱影）的作品页：左栏是渲染后的设计说明（标题、列表、表格、代码块都正常，没有原样的 `**`、`|---|`）；右栏有场数 / 局数摘要和招式表，"使用 / 命中 / 被挡 / 挥空 / 伤害占比"有数，至少一个招式带提示标签；下方对手表有 10 行，"看一场"打开的回放能校验通过。
3. 切到"通用 AI"标签：统计数字变化，URL 带 `set=generic`。
4. 打开 grok a3（`silk-fox`）与锚点 `silk-fox` 的作品页：两页的设计说明和统计不同（Review Focus 4）。
5. 在版本下拉框切到 v1 后打开任一作品页：设计说明照常（v1 也拷了 DESIGN.md 吗？——没有，P3a 不拷 DESIGN.md，所以 v1 显示"没有提交设计说明"；统计列显示"此版本（P3b 之前发布）没有使用统计"），帧数据表正常，无报错（Review Focus 2）。
6. 打开任一回放：画面下方有帧面板（两行，P1 / P2），播放时随帧更新，出招时显示"前摇 / 生效 / 收招 x/y"；血量曲线两条线、局间虚线、白色当前位置竖线；点曲线中部，画面跳到对应帧，帧号与面板同步。
7. 拖入一份本地记录文件（`?mode=replay`，不带 campaign；可以从 `runs/campaigns/p2-first/tournament-own/matches/0.json` 拿一份）：帧面板与血量曲线照常（Review Focus 5）。如果拖拽在自动化里做不到，改为用 `__arena.load(json)` 加载同一份文件。
8. 控制台没有报错。

截一张作品页的截图留作证据。

- [ ] **Step 4: 文档**

`docs/eval/p2-first.md` 的"版本与溯源"一节末尾加：

```markdown
- **v2**（P3b）：对局与回放摘要与 v1 完全相同，只是 board 里多了每件作品的使用统计、成本明细和设计说明，所以赛果 id 变了（`<填 v2 的前 12 位>`）。v1 保留，作品页在 v1 上只显示帧数据。
```

`apps/arena/README.md`，在 `?mode=board` 那一行之后加：

```markdown
- `?mode=work&campaign=p2-first&v=2&entry=<entryId>[&set=generic]`：作品页。左边是作品的 `DESIGN.md`，右边是帧数据、成本和它在循环赛里实际的招式使用统计，下面是逐个对手的战绩和回放。排名页的作品卡上有入口。回放页下方常驻帧面板（双方当前招式所处帧段、帧数优势、血量与能量）和可点击的血量曲线。
```

spec §10，在 P3 那一段（"P3 分五步……"）末尾加一句：

```markdown
P3b（2026-11-29）：作品页（设计说明与实际使用统计对照）与回放的帧面板、血量曲线，见 `docs/plans/2026-11-29-p3b-spectator.md`。
```

把 `<填 v2 的前 12 位>` 换成 Step 1 打印的真实值。

- [ ] **Step 5: 全量测试与提交**

Run: `pnpm typecheck` 和 `pnpm test`
Expected: 全部通过。

```bash
git add eval/results/p2-first.json docs/eval/p2-first.md apps/arena/README.md docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md
git status --short   # 确认没有 runs/、apps/arena/public/、docs/project-memory/ 下的文件
git ls-files --eol eval/results/p2-first.json docs/eval/p2-first.md apps/arena/README.md   # 都应是 i/lf
git commit -m "docs: publish p2-first v2 with usage stats and design notes; P3b spectator pages"
```

- [ ] **Step 6: 清理**

删掉 Step 3 加的 launch 配置、停掉预览。合并到 main 之后（需用户确认），在主检出运行一次 `pnpm eval publish eval/campaigns/p2-first.json`：预期打印 `按账本重新生成 v2（赛果 id 与账本一致）`，主检出的 `public/` 里 v1、v2 并存。
