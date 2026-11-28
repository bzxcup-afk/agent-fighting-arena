# P2d-3 排名页 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 网页上能看到战役的排名，也能点开任意一对作品的换边对局回放。这是 P2 的最后一条通过条件（spec §10："网页上可以看换边对局和排名"）。

**Architecture:**
1. 新命令 `pnpm eval publish <配置>` 把一个已评分的战役导出成静态数据，放在 `apps/arena/public/campaigns/<战役名>/`：
   - `board.json`：排名、作品、分项分、每场对局的摘要；
   - `fighters/<entryId>/`：每件作品的渲染产物；
   - `<mode>/<index>.json`：每场回放。
2. 前端新增 `?mode=board` 排名页（纯 DOM）。回放页和预览页加 `campaign` 参数，从战役目录取角色，并按**作品键**（不是角色 id）对上回放里的两边。
3. 不新增任何模型运行，不改判定和评分口径。

**Tech Stack:** TypeScript、Vitest、Vite 7、Babylon.js 8（只用于已有的回放 / 预览页）。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§8.3 评测协议、§10 分期）。上一份计划：`docs/plans/2026-11-28-p2d2-campaign-tournament.md`。

## Global Constraints

- 不改 `packages/sim`、`packages/spec/src/schema.ts`、`packages/spec/src/balance.ts`、`REACTION_DELAY`。
- 不改评分口径（`packages/eval/src/score.ts` 只读）；排名页显示的数字必须与 `pnpm eval score` 写出的 `report.md` 一致。
- 不调用任何付费模型；本计划没有付费步骤。
- 不提交 `docs/project-memory/`、`eval/tasks/private/`、`runs/`、`apps/arena/public/` 下的生成物。
- 合并到 `main`、推送都需要用户确认。
- 主检出 `E:\fightinggame` 被多个会话共用：在 worktree 里开发，不切主检出的分支。
- 所有界面文字用中文。

## Review Focus

1. **同名角色**：两件作品的角色 id 相同（p2-first 里 grok a3 与锚点都叫 `silk-fox`）。回放必须按作品键找角色，不能按角色 id；预期：两场回放各自加载正确的那件。（Task 3 测试 `entriesForReplay：同名角色按作品键区分`）
2. **循环赛与当前战役不一致**：例如重跑战役后没重跑循环赛，`summary.json` 的作品集合与 `collectWorks` 不同；预期：publish 拒绝并说明先重跑循环赛，而不是导出一份错位的榜。（Task 1 测试）
3. **有出错场次的循环赛**：预期与 `score` 一样拒绝发布（STOP-B 口径）。（Task 1 测试）
4. **只有自带 AI 循环赛、没跑通用 AI**：预期排名页正常显示，通用 AI 栏写"未运行"，不报错。（Task 1、Task 2 测试）
5. **重复发布**：第二次 publish 要清掉上一次的残留文件（作品被移除后不该还能在页面上打开）。（Task 1 测试）

---

## 文件结构

| 文件 | 职责 |
|---|---|
| `packages/eval/src/publish.ts`（新） | `entryId`、`Board` 类型、`publishCampaign` |
| `packages/eval/src/cli.ts`（改） | 加 `publish` 子命令 |
| `packages/eval/test/fixtures.ts`（新） | 从 `tournament.test.ts` 抽出的合成战役夹具 |
| `packages/eval/test/publish.test.ts`（新） | publish 测试 |
| `apps/arena/src/board-model.ts`（新） | 排名页与回放共用的纯函数：对阵矩阵、换边对局、链接、回放两边的解析 |
| `apps/arena/test/board-model.test.ts`（新） | 纯函数测试 |
| `apps/arena/src/load.ts`（改） | `FighterEntry.base`、`campaignIndex`、`loadBoard` |
| `apps/arena/src/board-ui.ts`（新） | 排名页 DOM |
| `apps/arena/src/replay-ui.ts`（改） | 可注入"回放 → 两个角色条目"的解析函数 |
| `apps/arena/src/main.ts`（改） | `board` 模式、`campaign` 参数 |
| `apps/arena/index.html`、`src/style.css`（改） | 排名页容器与样式 |
| `.gitignore`（改） | 已包含 `apps/arena/public/fighters/`，加 `apps/arena/public/campaigns/` |
| `docs/eval/p2-first.md`、`eval/README.md`、`apps/arena/README.md`、spec §10（改） | 文档 |

---

### Task 1: `pnpm eval publish` —— 把战役导出成静态数据

**Files:**
- Create: `packages/eval/src/publish.ts`
- Create: `packages/eval/test/fixtures.ts`
- Create: `packages/eval/test/publish.test.ts`
- Modify: `packages/eval/test/tournament.test.ts`（改为从 `fixtures.ts` 引入夹具，测试内容不变）
- Modify: `packages/eval/src/index.ts`、`packages/eval/src/cli.ts`、`.gitignore`

**Interfaces:**
- Consumes: `collectWorks(cfg, {anchorsDir})`、`Work`（`tournament.ts`）；`campaignDir`、`planCampaign`（`campaign.ts`）；`modelScores`、`workScores`、`subScores`、`ModelScore`、`WorkScore`、`SubScore`、`Pricing`（`score.ts`）；`loadAnchors`、`ANCHORS_DIR`（`anchors.ts`）；`MatchSummary`（`@arena/harness`）。
- Produces（Task 2–4 依赖）：
  ```ts
  export const entryId: (key: string) => string;
  export interface BoardWork {
    key: string; entryId: string; kind: 'entry' | 'anchor';
    contestant: string | null; attempt: number | null; fighterId: string;
    name: string; author: { model: string; host: string } | null; hash: string | null;
    own: WorkScore; generic: WorkScore | null;
  }
  export interface BoardMatch {
    index: number; p1: string; p2: string; winner: 0 | 1 | null; reason: string;
    wins: [number, number]; frames: number; startX: number; seed: number;
  }
  export type BoardMode = 'own' | 'generic';
  export interface Board {
    version: 1; name: string;
    contestants: { id: string; host: string; model: string; effort?: string }[];
    works: BoardWork[];
    models: { own: ModelScore[]; generic: ModelScore[] | null };
    sub: SubScore[];
    matches: { own: BoardMatch[]; generic: BoardMatch[] | null };
    pricingSource: string | null;
  }
  export interface PublishOpts { publicDir: string; anchorsDir?: string; pricing?: Pricing; pricingSource?: string | null; iterations: number; seed: number }
  export function publishCampaign(cfg: CampaignConfig, o: PublishOpts): Promise<Board>;
  ```
  磁盘布局（`<pub> = <publicDir>/campaigns/<cfg.name>`）：
  - `<pub>/board.json`：`Board`
  - `<pub>/fighters.json`：`{ id: string; files: string[]; base: string }[]`，`base = /campaigns/<name>/fighters/<entryId>/`
  - `<pub>/fighters/<entryId>/`：`fighter.glb`、`frames.json`、`anim.json`、`moves.json`，以及存在的 `manifest.json`、`fx.json`、`brain.js`
  - `<pub>/<mode>/<index>.json`：原样拷贝的回放文件（`{ job, record }`）
  - `<publicDir>/campaigns/index.json`：已发布战役名的有序列表

- [ ] **Step 1: 抽出夹具**

把 `tournament.test.ts` 顶部的 `FILES`、`fighter`、`attempt`、`setup` 原样移到 `packages/eval/test/fixtures.ts` 并 `export`。`fighter()` 额外写两个渲染产物（不进 v2 哈希，现有测试不受影响）：

```ts
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeTestPack } from '@arena/spec/testing';
import { submissionHash } from '@arena/agent-kit';

export const FILES = ['build.py', 'moves.json'];
/** 一个合成角色目录（含 out/frames.json 与占位的 fighter.glb、anim.json），返回 v2 哈希 */
export function fighter(dir: string, tag: string): string {
  mkdirSync(join(dir, 'out'), { recursive: true });
  const { moves, frames } = makeTestPack();
  writeFileSync(join(dir, 'moves.json'), JSON.stringify(moves));
  writeFileSync(join(dir, 'build.py'), `# ${tag}\n`);
  writeFileSync(join(dir, 'out', 'frames.json'), JSON.stringify(frames));
  writeFileSync(join(dir, 'out', 'fighter.glb'), `glb ${tag}`);
  writeFileSync(join(dir, 'out', 'anim.json'), '{}');
  return submissionHash(FILES, dir, 2);
}
/** 一个尝试工作区：报名目录里放合成角色，attempt.json 记录报名 */
export function attempt(root: string, rel: string, fighterId: string, status: string, tag: string) {
  const ws = join(root, rel);
  const sub = join(ws, '.arena', 'submission', fighterId);
  const hash = fighter(sub, tag);
  writeFileSync(join(ws, '.arena', 'attempt.json'), JSON.stringify({ status, submission: status === 'submitted' ? { id: fighterId, hash, hashVersion: 2, files: FILES, dir: sub } : null }));
  return { sub, hash };
}
export function setup() {
  const root = mkdtempSync(join(tmpdir(), 'tour-'));
  const a1 = attempt(root, 'old/a1', 'fox', 'submitted', 'a');
  attempt(root, 'old/b1', 'fox', 'submitted', 'b');
  attempt(root, 'old/b2', 'wolf', 'timeout', 'c');
  const anchors = join(root, 'anchors');
  const ancHash = fighter(join(anchors, 'anc'), 'anchor');
  writeFileSync(join(anchors, 'anchors.json'), JSON.stringify([{ id: 'anc', source: 't', model: 'm', host: 'h', hash: ancHash }]));
  const cfg = {
    name: 'c1', root, attempts: 2, maxTurns: 300, hours: 3,
    contestants: [{ id: 'A', host: 'grok', model: 'm' }, { id: 'B', host: 'claude', model: 'm' }],
    tasks: [{ id: 't', file: 'eval/tasks/public/lure-and-punish.md' }],
    workspaces: { 'A/t': ['old/a1'], 'B/t': ['old/b1', 'old/b2'] },
  };
  return { root, cfg, anchors, a1 };
}
```

`tournament.test.ts` 删掉这些定义，改为 `import { FILES, fighter, setup } from './fixtures';`（按它实际用到的名字）。

Run: `pnpm vitest run packages/eval/test/tournament.test.ts`
Expected: 与改动前相同的测试数全部 PASS。

- [ ] **Step 2: 写失败的测试**

`packages/eval/test/publish.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { campaignDir } from '../src/campaign';
import { collectWorks, runTournament } from '../src/tournament';
import { entryId, publishCampaign, type Board } from '../src/publish';
import { setup } from './fixtures';

const OPTS = { iterations: 200, seed: 7 };

async function campaign(modes: ('own' | 'generic')[] = ['own']) {
  const s = setup();
  const works = await collectWorks(s.cfg as never, { anchorsDir: s.anchors });
  for (const mode of modes) {
    await runTournament(works, { mode, repeats: 1, startXs: [1500, 2500], seed: 1, workers: 0, outDir: join(campaignDir(s.cfg as never), `tournament-${mode}`) });
  }
  const publicDir = mkdtempSync(join(tmpdir(), 'pub-'));
  return { ...s, works, publicDir, pub: join(publicDir, 'campaigns', 'c1') };
}
const read = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;

describe('entryId', () => {
  it('作品键转成 URL 与文件名都安全的 id，且不同键不同 id', () => {
    expect(entryId('deepseek@claude/lure-and-punish/a1')).toBe('deepseek-claude-lure-and-punish-a1');
    expect(entryId('anchor/silk-fox')).toBe('anchor-silk-fox');
    expect(entryId('A/t/a1')).not.toBe(entryId('B/t/a1'));
  });
});

describe('publishCampaign', () => {
  it('同名角色的两件作品各有自己的条目和产物目录', async () => {
    const c = await campaign();
    const board = await publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS });
    const fox = board.works.filter(w => w.fighterId === 'fox');
    expect(fox.map(w => w.entryId).sort()).toEqual(['A-t-a1', 'B-t-a1']);
    const idx = read<{ id: string; files: string[]; base: string }[]>(join(c.pub, 'fighters.json'));
    expect(idx.map(e => e.id).sort()).toEqual(['A-t-a1', 'B-t-a1', 'anchor-anc']);
    for (const e of idx) {
      expect(e.base).toBe(`/campaigns/c1/fighters/${e.id}/`);
      for (const f of ['fighter.glb', 'frames.json', 'anim.json', 'moves.json']) expect(existsSync(join(c.pub, 'fighters', e.id, f)), `${e.id}/${f}`).toBe(true);
    }
    expect(readFileSync(join(c.pub, 'fighters', 'A-t-a1', 'fighter.glb'), 'utf8')).toBe('glb a');
    expect(readFileSync(join(c.pub, 'fighters', 'B-t-a1', 'fighter.glb'), 'utf8')).toBe('glb b');
  });

  it('每场对局都有摘要（含起始距离、种子）和拷贝的回放', async () => {
    const c = await campaign();
    const board = await publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS });
    // 3 件作品，有序对 6 组 × 2 个起始距离 × 1 个种子
    expect(board.matches.own).toHaveLength(12);
    expect(new Set(board.matches.own.map(m => m.startX))).toEqual(new Set([1500, 2500]));
    for (const m of board.matches.own) {
      const rep = read<{ job: { index: number; seed: number }; record: unknown }>(join(c.pub, 'own', `${m.index}.json`));
      expect(rep.job.index).toBe(m.index);
      expect(rep.job.seed).toBe(m.seed);
    }
    expect(board.matches.generic).toBeNull();
    expect(board.models.generic).toBeNull();
    expect(board.works.every(w => w.generic === null)).toBe(true);
  });

  it('分数与 score 命令同口径：模型分、作品分、哈希', async () => {
    const c = await campaign(['own', 'generic']);
    const board = await publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS });
    const own = read<{ works: never[]; results: never[] }>(join(campaignDir(c.cfg as never), 'tournament-own', 'summary.json'));
    const { modelScores, workScores } = await import('../src/score');
    expect(board.models.own).toEqual(modelScores(own.works, own.results, { ...OPTS, contestants: ['A', 'B'] }));
    expect(board.works.find(w => w.key === 'A/t/a1')!.own).toEqual(workScores(own.works, own.results).find(w => w.key === 'A/t/a1'));
    expect(board.works.find(w => w.key === 'A/t/a1')!.hash).toBe(c.a1.hash);
    expect(board.works.find(w => w.key === 'anchor/anc')!.kind).toBe('anchor');
    expect(board.matches.generic).toHaveLength(12);
    expect(board.works.every(w => w.generic !== null)).toBe(true);
  });

  it('循环赛里有出错场次：拒绝发布', async () => {
    const c = await campaign();
    const f = join(campaignDir(c.cfg as never), 'tournament-own', 'summary.json');
    const s = read<{ results: { error: string | null }[] }>(f);
    s.results[0]!.error = 'boom';
    writeFileSync(f, JSON.stringify(s));
    await expect(publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS })).rejects.toThrow(/出错/);
  });

  it('循环赛的作品集合与当前战役不一致：拒绝发布', async () => {
    const c = await campaign();
    const f = join(campaignDir(c.cfg as never), 'tournament-own', 'summary.json');
    const s = read<{ works: { key: string }[] }>(f);
    s.works = s.works.filter(w => w.key !== 'B/t/a1');
    writeFileSync(f, JSON.stringify(s));
    await expect(publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS })).rejects.toThrow(/不一致/);
  });

  it('没跑自带 AI 循环赛：拒绝发布', async () => {
    const c = await campaign([]);
    await expect(publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS })).rejects.toThrow(/自带 AI/);
  });

  it('重复发布清掉上一次的残留；战役列表去重', async () => {
    const c = await campaign();
    await publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS });
    writeFileSync(join(c.pub, 'stale.txt'), 'x');
    await publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS });
    expect(existsSync(join(c.pub, 'stale.txt'))).toBe(false);
    expect(read<string[]>(join(c.publicDir, 'campaigns', 'index.json'))).toEqual(['c1']);
    expect(read<Board>(join(c.pub, 'board.json')).version).toBe(1);
  });
});
```

- [ ] **Step 3: 运行，确认失败**

Run: `pnpm vitest run packages/eval/test/publish.test.ts`
Expected: FAIL，`Cannot find module '../src/publish'`（或等价的解析错误）。

- [ ] **Step 4: 实现 `publish.ts`**

```ts
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { MatchSummary } from '@arena/harness';
import { ANCHORS_DIR, loadAnchors } from './anchors';
import type { CampaignConfig } from './campaign-config';
import { campaignDir, planCampaign } from './campaign';
import { modelScores, subScores, workScores, type ModelScore, type Pricing, type SubScore, type WorkScore } from './score';
import { collectWorks, type Work } from './tournament';

/** 作品键 → 前端条目 id（URL 与文件名安全）。不用角色 id：不同作品的角色 id 可能相同 */
export const entryId = (key: string) => key.replace(/[^A-Za-z0-9.-]+/g, '-');

export interface BoardWork {
  key: string; entryId: string; kind: 'entry' | 'anchor';
  contestant: string | null; attempt: number | null; fighterId: string;
  name: string; author: { model: string; host: string } | null; hash: string | null;
  own: WorkScore; generic: WorkScore | null;
}
export interface BoardMatch {
  index: number; p1: string; p2: string; winner: 0 | 1 | null; reason: string;
  wins: [number, number]; frames: number; startX: number; seed: number;
}
export type BoardMode = 'own' | 'generic';
export interface Board {
  version: 1; name: string;
  contestants: { id: string; host: string; model: string; effort?: string }[];
  works: BoardWork[];
  models: { own: ModelScore[]; generic: ModelScore[] | null };
  sub: SubScore[];
  matches: { own: BoardMatch[]; generic: BoardMatch[] | null };
  pricingSource: string | null;
}
export interface PublishOpts { publicDir: string; anchorsDir?: string; pricing?: Pricing; pricingSource?: string | null; iterations: number; seed: number }

interface Summary { works: Work[]; results: MatchSummary[] }
const RENDER_FILES = ['fighter.glb', 'frames.json', 'anim.json'];
const OPTIONAL_FILES = ['manifest.json', 'fx.json', 'brain.js'];
const readJson = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;

function readSummary(dir: string, mode: BoardMode): Summary | null {
  const f = join(dir, `tournament-${mode}`, 'summary.json');
  if (!existsSync(f)) return null;
  const s = readJson<Summary>(f);
  const bad = s.results.filter(r => r.error !== null).length;
  if (bad) throw new Error(`${mode} 循环赛里有 ${bad} 场出错（STOP-B），不发布`);
  return s;
}

function sameKeys(a: Work[], b: Work[]): boolean {
  const x = a.map(w => w.key).sort();
  const y = b.map(w => w.key).sort();
  return x.length === y.length && x.every((k, i) => k === y[i]);
}

/** 作品的报名哈希：参赛作品读 attempt.json，锚点读 anchors.json */
function workHash(w: Work, anchorsDir: string): string | null {
  if (w.kind === 'anchor') return loadAnchors(anchorsDir).find(a => `anchor/${a.id}` === w.key)?.hash ?? null;
  const f = join(dirname(dirname(w.dir)), 'attempt.json');
  return existsSync(f) ? (readJson<{ submission?: { hash?: string } }>(f).submission?.hash ?? null) : null;
}

function matchesOf(dir: string, mode: BoardMode, s: Summary, outDir: string): BoardMatch[] {
  mkdirSync(outDir, { recursive: true });
  return s.results.map(r => {
    const src = join(dir, `tournament-${mode}`, 'matches', `${r.index}.json`);
    if (!existsSync(src)) throw new Error(`缺少回放文件：${src}`);
    const { job } = readJson<{ job: { startX: number; seed: number } }>(src);
    copyFileSync(src, join(outDir, `${r.index}.json`));
    return { index: r.index, p1: r.p1, p2: r.p2, winner: r.winner, reason: r.reason, wins: r.wins, frames: r.frames, startX: job.startX, seed: job.seed };
  }).sort((a, b) => a.index - b.index);
}

export async function publishCampaign(cfg: CampaignConfig, o: PublishOpts): Promise<Board> {
  const dir = campaignDir(cfg);
  const own = readSummary(dir, 'own');
  if (!own) throw new Error(`还没有自带 AI 循环赛结果，先运行 pnpm eval tournament`);
  const generic = readSummary(dir, 'generic');
  const anchorsDir = o.anchorsDir ?? ANCHORS_DIR;
  const works = await collectWorks(cfg, { anchorsDir });
  for (const [mode, s] of [['own', own], ['generic', generic]] as const) {
    if (s && !sameKeys(s.works, works)) throw new Error(`${mode} 循环赛的作品与当前战役不一致：先重跑循环赛再发布`);
  }
  const ids = works.map(w => entryId(w.key));
  if (new Set(ids).size !== ids.length) throw new Error(`作品键转成条目 id 后重复：${ids.join('、')}`);

  const pub = join(o.publicDir, 'campaigns', cfg.name);
  rmSync(pub, { recursive: true, force: true });
  mkdirSync(join(pub, 'fighters'), { recursive: true });

  const ownScores = workScores(own.works, own.results);
  const genericScores = generic ? workScores(generic.works, generic.results) : null;
  const index: { id: string; files: string[]; base: string }[] = [];
  const boardWorks: BoardWork[] = works.map(w => {
    const id = entryId(w.key);
    const dst = join(pub, 'fighters', id);
    mkdirSync(dst, { recursive: true });
    for (const f of RENDER_FILES) copyFileSync(join(w.dir, 'out', f), join(dst, f));
    copyFileSync(join(w.dir, 'moves.json'), join(dst, 'moves.json'));
    const files = OPTIONAL_FILES.filter(f => existsSync(join(w.dir, f)));
    for (const f of files) copyFileSync(join(w.dir, f), join(dst, f));
    index.push({ id, files, base: `/campaigns/${cfg.name}/fighters/${id}/` });
    const manifest = files.includes('manifest.json') ? readJson<{ name?: string; author?: { model: string; host: string } }>(join(w.dir, 'manifest.json')) : {};
    return {
      key: w.key, entryId: id, kind: w.kind, contestant: w.contestant, attempt: w.attempt, fighterId: w.fighterId,
      name: manifest.name ?? w.fighterId, author: manifest.author ?? null, hash: workHash(w, anchorsDir),
      own: ownScores.find(s => s.key === w.key)!,
      generic: genericScores?.find(s => s.key === w.key) ?? null,
    };
  });
  writeFileSync(join(pub, 'fighters.json'), JSON.stringify(index));

  const contestants = cfg.contestants.map(c => c.id);
  const board: Board = {
    version: 1,
    name: cfg.name,
    contestants: cfg.contestants.map(c => ({ id: c.id, host: c.host, model: c.model, ...(c.effort ? { effort: c.effort } : {}) })),
    works: boardWorks,
    models: {
      own: modelScores(own.works, own.results, { iterations: o.iterations, seed: o.seed, contestants }),
      generic: generic ? modelScores(generic.works, generic.results, { iterations: o.iterations, seed: o.seed, contestants }) : null,
    },
    sub: subScores(planCampaign(cfg), cfg, { pricing: o.pricing }),
    matches: {
      own: matchesOf(dir, 'own', own, join(pub, 'own')),
      generic: generic ? matchesOf(dir, 'generic', generic, join(pub, 'generic')) : null,
    },
    pricingSource: o.pricingSource ?? null,
  };
  writeFileSync(join(pub, 'board.json'), JSON.stringify(board));

  const listFile = join(o.publicDir, 'campaigns', 'index.json');
  const list = existsSync(listFile) ? readJson<string[]>(listFile) : [];
  writeFileSync(listFile, JSON.stringify([...new Set([...list, cfg.name])].sort()));
  return board;
}
```

`packages/eval/src/index.ts` 加 `export * from './publish';`。

- [ ] **Step 5: 运行，确认通过**

Run: `pnpm vitest run packages/eval/test/publish.test.ts packages/eval/test/tournament.test.ts`
Expected: 全部 PASS。

- [ ] **Step 6: CLI 子命令**

`packages/eval/src/cli.ts`：

1. `USAGE` 加一行：`  pnpm eval publish <配置文件> [--out apps/arena/public]`。
2. `parseArgs` 的 `options` 加 `out: { type: 'string' }`。
3. import `publishCampaign` from `'./publish'`；在 `score` 分支之后加：

```ts
  if (cmd === 'publish' && file) {
    const cfg = loadCampaign(file);
    const pricingFile = join(REPO_ROOT, 'eval', 'pricing.json');
    const pricing = existsSync(pricingFile) ? (JSON.parse(readFileSync(pricingFile, 'utf8')) as Pricing) : undefined;
    const publicDir = values.out ?? join(REPO_ROOT, 'apps', 'arena', 'public');
    const board = await publishCampaign(cfg, {
      publicDir, pricing, pricingSource: pricing ? 'eval/pricing.json' : null,
      iterations: BOOTSTRAP_ITERATIONS, seed: BOOTSTRAP_SEED,
    });
    console.log(`已发布 ${cfg.name}：${board.works.length} 件作品，${board.matches.own.length} 场自带 AI 回放${board.matches.generic ? `、${board.matches.generic.length} 场通用 AI 回放` : ''}\n打开 http://127.0.0.1:5190/?mode=board&campaign=${encodeURIComponent(cfg.name)}`);
    return 0;
  }
```

`.gitignore` 在 `apps/arena/public/fighters/` 下一行加 `apps/arena/public/campaigns/`。

- [ ] **Step 7: 全量测试并提交**

Run: `pnpm test`
Expected: 全部 PASS（基线 659 + 本任务新增的 8 个）。

```bash
git add packages/eval/src/publish.ts packages/eval/src/index.ts packages/eval/src/cli.ts packages/eval/test/fixtures.ts packages/eval/test/publish.test.ts packages/eval/test/tournament.test.ts .gitignore
git commit -m "feat(eval): publish a scored campaign as static board data, per-work fighter assets and replays"
```

---

### Task 2: 排名页与回放共用的纯函数

**Files:**
- Create: `apps/arena/src/board-model.ts`
- Create: `apps/arena/test/board-model.test.ts`
- Modify: `apps/arena/package.json`（devDependencies 加 `"@arena/eval": "workspace:*"`，只用类型），然后 `pnpm install --offline`

**Interfaces:**
- Consumes: `Board`、`BoardMatch`、`BoardMode`、`BoardWork`（Task 1，`import type` from `@arena/eval`）。
- Produces（Task 3、4 依赖）：
  ```ts
  export interface Cell { score: number; played: number }
  export function ranked(board: Board, mode: BoardMode): BoardWork[];
  export function pairCell(board: Board, mode: BoardMode, a: string, b: string): Cell;
  export function pairGames(board: Board, mode: BoardMode, a: string, b: string): { aAsP1: BoardMatch[]; bAsP1: BoardMatch[] };
  export function replayHref(campaign: string, mode: BoardMode, index: number): string;
  export function previewHref(campaign: string, entry: string): string;
  export function entriesForReplay<E extends { id: string }>(raw: unknown, index: E[], board: Board | null): [E, E];
  export const pct: (x: number | null | undefined) => string;
  ```

- [ ] **Step 1: 写失败的测试**

`apps/arena/test/board-model.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import type { Board, BoardMatch, BoardWork } from '@arena/eval';
import { entriesForReplay, pairCell, pairGames, pct, previewHref, ranked, replayHref } from '../src/board-model';

const ws = (key: string, fighterId: string, rate: number, grate: number | null): BoardWork => ({
  key, entryId: key.replace(/[^A-Za-z0-9.-]+/g, '-'), kind: key.startsWith('anchor/') ? 'anchor' : 'entry',
  contestant: key.startsWith('anchor/') ? null : key.split('/')[0]!, attempt: 1, fighterId, name: fighterId, author: null, hash: null,
  own: { key, played: 4, score: rate * 4, rate, vsCrossModel: { played: 0, rate: 0 } },
  generic: grate === null ? null : { key, played: 4, score: grate * 4, rate: grate, vsCrossModel: { played: 0, rate: 0 } },
});
const m = (index: number, p1: string, p2: string, winner: 0 | 1 | null, startX = 1500, seed = index): BoardMatch =>
  ({ index, p1, p2, winner, reason: 'match', wins: [0, 0], frames: 100, startX, seed });

const board: Board = {
  version: 1, name: 'c1', contestants: [],
  works: [ws('G/t/a3', 'silk-fox', 0.4, 0.7), ws('anchor/silk-fox', 'silk-fox', 0.6, 0.3)],
  models: { own: [], generic: null }, sub: [], pricingSource: null,
  matches: {
    own: [m(0, 'G/t/a3', 'anchor/silk-fox', 0, 2500), m(1, 'G/t/a3', 'anchor/silk-fox', null, 1500), m(2, 'anchor/silk-fox', 'G/t/a3', 0), m(3, 'anchor/silk-fox', 'G/t/a3', 1)],
    generic: null,
  },
};

describe('排名与对阵', () => {
  it('ranked：按该模式得分率从高到低；通用 AI 未运行时返回空', () => {
    expect(ranked(board, 'own').map(w => w.key)).toEqual(['anchor/silk-fox', 'G/t/a3']);
    expect(ranked({ ...board, works: board.works.map(w => ({ ...w, generic: null })) }, 'generic')).toEqual([]);
  });
  it('pairCell：a 对 b 的得分（两边都算，平局 0.5）', () => {
    // G 当 P1：赢 1、平 1 → 1.5；G 当 P2：输 1（index 2）、赢 1（index 3）→ 1
    expect(pairCell(board, 'own', 'G/t/a3', 'anchor/silk-fox')).toEqual({ score: 2.5, played: 4 });
    expect(pairCell(board, 'own', 'anchor/silk-fox', 'G/t/a3')).toEqual({ score: 1.5, played: 4 });
    expect(pairCell(board, 'generic', 'G/t/a3', 'anchor/silk-fox')).toEqual({ score: 0, played: 0 });
  });
  it('pairGames：分成 a 当 P1 / b 当 P1 两组，按起始距离、种子排序', () => {
    const g = pairGames(board, 'own', 'G/t/a3', 'anchor/silk-fox');
    expect(g.aAsP1.map(x => x.index)).toEqual([1, 0]);
    expect(g.bAsP1.map(x => x.index)).toEqual([2, 3]);
  });
  it('链接', () => {
    expect(replayHref('p2 first', 'own', 12)).toBe('?mode=replay&campaign=p2+first&set=own&match=12');
    expect(previewHref('c1', 'G-t-a3')).toBe('?mode=preview&campaign=c1&p1=G-t-a3&view=side');
    expect(pct(0.4123)).toBe('41.2%');
    expect(pct(null)).toBe('—');
  });
});

describe('entriesForReplay', () => {
  const index = [{ id: 'G-t-a3' }, { id: 'anchor-silk-fox' }, { id: 'silk-fox' }];
  const rec = (p1: string, p2: string) => ({ p1: { id: p1 }, p2: { id: p2 } });
  it('同名角色按作品键区分（战役回放带 job）', () => {
    const raw = { job: { p1: { key: 'anchor/silk-fox' }, p2: { key: 'G/t/a3' } }, record: rec('silk-fox', 'silk-fox') };
    expect(entriesForReplay(raw, index, board).map(e => e.id)).toEqual(['anchor-silk-fox', 'G-t-a3']);
  });
  it('没有战役：沿用角色 id', () => {
    expect(entriesForReplay({ record: rec('silk-fox', 'silk-fox') }, index, null).map(e => e.id)).toEqual(['silk-fox', 'silk-fox']);
    expect(entriesForReplay(rec('silk-fox', 'silk-fox'), index, null).map(e => e.id)).toEqual(['silk-fox', 'silk-fox']);
  });
  it('战役回放缺 job 或作品不在榜上：报错说明原因', () => {
    expect(() => entriesForReplay({ record: rec('silk-fox', 'silk-fox') }, index, board)).toThrow(/作品键/);
    const raw = { job: { p1: { key: 'X/t/a1' }, p2: { key: 'G/t/a3' } }, record: rec('a', 'b') };
    expect(() => entriesForReplay(raw, index, board)).toThrow(/X\/t\/a1/);
  });
  it('角色 id 不在列表：报错', () => {
    expect(() => entriesForReplay(rec('nope', 'silk-fox'), index, null)).toThrow(/nope/);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run apps/arena/test/board-model.test.ts`
Expected: FAIL，找不到 `../src/board-model`。

- [ ] **Step 3: 实现 `board-model.ts`**

```ts
import type { Board, BoardMatch, BoardMode, BoardWork } from '@arena/eval';

export interface Cell { score: number; played: number }

export const pct = (x: number | null | undefined) => (x === null || x === undefined ? '—' : `${(x * 100).toFixed(1)}%`);

const scoreOf = (w: BoardWork, mode: BoardMode) => (mode === 'own' ? w.own : w.generic);

/** 该模式下有成绩的作品，按得分率从高到低（同分按键） */
export function ranked(board: Board, mode: BoardMode): BoardWork[] {
  return board.works
    .filter(w => scoreOf(w, mode))
    .sort((a, b) => scoreOf(b, mode)!.rate - scoreOf(a, mode)!.rate || a.key.localeCompare(b.key));
}

const matchesOf = (board: Board, mode: BoardMode) => (mode === 'own' ? board.matches.own : board.matches.generic) ?? [];

/** a 对 b 的总得分：a 当 P1 和当 P2 的场次都算，胜 1、平 0.5 */
export function pairCell(board: Board, mode: BoardMode, a: string, b: string): Cell {
  let score = 0, played = 0;
  for (const m of matchesOf(board, mode)) {
    const side = m.p1 === a && m.p2 === b ? 0 : m.p1 === b && m.p2 === a ? 1 : -1;
    if (side < 0) continue;
    played++;
    score += m.winner === null ? 0.5 : m.winner === side ? 1 : 0;
  }
  return { score, played };
}

const byStart = (x: BoardMatch, y: BoardMatch) => x.startX - y.startX || x.seed - y.seed;

/** 换边对局：a 当 P1 的一组、b 当 P1 的一组 */
export function pairGames(board: Board, mode: BoardMode, a: string, b: string): { aAsP1: BoardMatch[]; bAsP1: BoardMatch[] } {
  const all = matchesOf(board, mode);
  return {
    aAsP1: all.filter(m => m.p1 === a && m.p2 === b).sort(byStart),
    bAsP1: all.filter(m => m.p1 === b && m.p2 === a).sort(byStart),
  };
}

export const replayHref = (campaign: string, mode: BoardMode, index: number) =>
  `?${new URLSearchParams({ mode: 'replay', campaign, set: mode, match: String(index) })}`;
export const previewHref = (campaign: string, entry: string) =>
  `?${new URLSearchParams({ mode: 'preview', campaign, p1: entry, view: 'side' })}`;

interface RawReplay { job?: { p1?: { key?: string }; p2?: { key?: string } }; record?: { p1?: { id?: string }; p2?: { id?: string } }; p1?: { id?: string }; p2?: { id?: string } }

/**
 * 回放 → 两边的角色条目。
 * 战役回放：按 job 里的作品键找（不同作品的角色 id 可能相同）；普通回放：按记录里的角色 id 找。
 */
export function entriesForReplay<E extends { id: string }>(raw: unknown, index: E[], board: Board | null): [E, E] {
  const r = (raw ?? {}) as RawReplay;
  const find = (id: string, what: string) => {
    const e = index.find(x => x.id === id);
    if (!e) throw new Error(`回放里的${what} "${id}" 不在当前角色列表里`);
    return e;
  };
  if (board) {
    const keys = [r.job?.p1?.key, r.job?.p2?.key];
    if (!keys[0] || !keys[1]) throw new Error('战役回放缺少作品键（job.p1.key / job.p2.key），无法区分同名角色');
    return keys.map(k => {
      const w = board.works.find(x => x.key === k);
      if (!w) throw new Error(`回放里的作品 "${k}" 不在战役 ${board.name} 的榜上`);
      return find(w.entryId, '作品');
    }) as [E, E];
  }
  const rec = r.record ?? r;
  return [find(rec.p1?.id ?? '', '角色'), find(rec.p2?.id ?? '', '角色')];
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm vitest run apps/arena/test/board-model.test.ts`
Expected: 全部 PASS。

- [ ] **Step 5: 提交**

Run: `pnpm test`
Expected: 全部 PASS。

```bash
git add apps/arena/src/board-model.ts apps/arena/test/board-model.test.ts apps/arena/package.json pnpm-lock.yaml
git commit -m "feat(arena): board view model — ranking, pair cells, side-swapped games, replay entry resolution by work key"
```

---

### Task 3: 回放页与预览页接入战役数据

**Files:**
- Modify: `apps/arena/src/load.ts`、`apps/arena/src/replay-ui.ts`、`apps/arena/src/main.ts`

**Interfaces:**
- Consumes: `entriesForReplay`（Task 2）、`Board`（Task 1）。
- Produces（Task 4 依赖）：
  ```ts
  // load.ts
  export interface FighterEntry { id: string; files: string[]; base?: string }
  export function campaignIndex(name: string): Promise<FighterEntry[]>;
  export function loadBoard(name: string): Promise<Board>;
  export function campaignList(): Promise<string[]>;
  // replay-ui.ts
  export function startReplay(q: URLSearchParams, index: FighterEntry[], board?: Board | null): Promise<void>;
  ```
  URL：`?mode=replay&campaign=<名>&set=own|generic&match=<index>`；`?mode=preview&campaign=<名>&p1=<entryId>&view=side`。

这一任务是浏览器接线，逻辑已在 Task 2 测过；验证放在 Step 4 的浏览器检查。

- [ ] **Step 1: `load.ts`**

1. `FighterEntry` 加可选 `base?: string`。
2. `loadFighter` 第一行改为 `const base = e.base ?? \`/fighters/${encodeURIComponent(e.id)}/\`;`。
3. 文件顶部 `import type { Board } from '@arena/eval';`，末尾加：

```ts
const campaignPath = (name: string) => `/campaigns/${encodeURIComponent(name)}/`;

export async function campaignList(): Promise<string[]> {
  const raw = await text('/campaigns/index.json').catch(() => { throw new Error('还没有发布任何战役。请先运行：pnpm eval publish <配置文件>'); });
  return JSON.parse(raw) as string[];
}
export async function campaignIndex(name: string): Promise<FighterEntry[]> {
  const raw = await text(campaignPath(name) + 'fighters.json').catch(() => { throw new Error(`没有找到战役 "${name}"。请先运行：pnpm eval publish eval/campaigns/${name}.json`); });
  return JSON.parse(raw) as FighterEntry[];
}
export async function loadBoard(name: string): Promise<Board> {
  const b = JSON.parse(await text(campaignPath(name) + 'board.json')) as Board;
  if (b.version !== 1) throw new Error(`战役 ${name} 的 board.json 版本不受支持：${String(b.version)}`);
  return b;
}
```

- [ ] **Step 2: `replay-ui.ts`**

1. import `entriesForReplay` from `'./board-model'`，`import type { Board } from '@arena/eval';`。
2. 签名改为 `startReplay(q: URLSearchParams, index: FighterEntry[], board: Board | null = null)`。
3. `load(raw)` 里删掉按 `rec.p1.id / rec.p2.id` 在 `index` 里找条目的那段 `entries` 计算，改为：

```ts
    const entries = entriesForReplay(raw, index, board);
```

4. 读取回放来源的末段改为：

```ts
  const campaign = q.get('campaign');
  const match = q.get('match');
  const src = campaign && match !== null
    ? `/campaigns/${encodeURIComponent(campaign)}/${q.get('set') === 'generic' ? 'generic' : 'own'}/${encodeURIComponent(match)}.json`
    : q.get('src');
  if (src) {
    const r = await fetch(src);
    if (!r.ok) throw new Error(`读取回放 ${src} 失败：HTTP ${r.status}`);
    await load(await r.json());
  }
  if (campaign) {
    const back = document.createElement('a');
    back.id = 'board-back';
    back.href = `?${new URLSearchParams({ mode: 'board', campaign })}`;
    back.textContent = `← 返回 ${campaign} 排名`;
    $('replay').prepend(back);
  }
```

- [ ] **Step 3: `main.ts`**

```ts
import { campaignIndex, fighterIndex, loadBoard } from './load';
import { startBoard } from './board-ui';
// …
async function main(): Promise<void> {
  const q = new URLSearchParams(location.search);
  const mode = q.get('mode') ?? 'local';
  const campaign = q.get('campaign');
  if (mode === 'board') return startBoard(q);
  const index = campaign ? await campaignIndex(campaign) : await fighterIndex();
  if (mode === 'preview') return startPreview(q, index);
  mountMenu(index, q);
  if (mode === 'replay') return startReplay(q, index, campaign ? await loadBoard(campaign) : null);
  if (mode !== 'local' && mode !== 'cpu' && mode !== 'watch') throw new Error(`未知模式 "${mode}"：可用 local、cpu、watch、replay、preview、board`);
  document.body.dataset.mode = mode;
  return startPlay(mode, q, index);
}
```

`board-ui.ts` 在 Task 4 创建；本任务先放一个占位实现，让编译通过：

```ts
export async function startBoard(_q: URLSearchParams): Promise<void> {
  throw new Error('排名页尚未实现');
}
```

- [ ] **Step 4: 浏览器检查（用 p2-first 真实数据）**

前置：把战役数据拷进本 worktree 的 `runs/`（`runs/` 不进 git；源是 `E:/fightinggame/runs/campaigns/p2-first`，若主检出还没有则用 `E:/fightinggame-p2d2/runs/campaigns/p2-first`），然后发布：

```bash
cp -r <源>/p2-first runs/campaigns/
pnpm eval publish eval/campaigns/p2-first.json
```

Expected: `已发布 p2-first：11 件作品，660 场自带 AI 回放、660 场通用 AI 回放`。

启动 `pnpm arena`（5190），依次打开并检查：

1. 找一场 grok a3（绛纱狐，键 `grok-4.6@grok/lure-and-punish/a3`）对锚点丝影狐（`anchor/silk-fox`）的场次 index（从 `board.json` 的 `matches.own` 里找），打开 `?mode=replay&campaign=p2-first&set=own&match=<index>`。Expected：状态栏显示 `✓ 回放校验一致`；两边名字分别是"绛纱狐"和"丝影狐"（不是两个同样的）；页面左上有"← 返回 p2-first 排名"。
2. 同一对的 `set=generic` 场次：同样 `✓ 回放校验一致`。
3. `?mode=preview&campaign=p2-first&p1=anchor-silk-fox&view=side`：角色正常显示，无报错。
4. 不带 `campaign` 的旧用法 `?mode=watch&p1=spar-zoner&p2=spar-counter&seed=7` 照常工作。

任何一项不符：用 superpowers:systematic-debugging 查原因，不要改测试迁就。

- [ ] **Step 5: 提交**

Run: `pnpm test`
Expected: 全部 PASS。

```bash
git add apps/arena/src/load.ts apps/arena/src/replay-ui.ts apps/arena/src/main.ts apps/arena/src/board-ui.ts
git commit -m "feat(arena): replay and preview read published campaign fighters; replays resolve sides by work key"
```

---

### Task 4: 排名页 `?mode=board`

**Files:**
- Modify: `apps/arena/src/board-ui.ts`（替换占位）、`apps/arena/index.html`、`apps/arena/src/style.css`

**Interfaces:**
- Consumes: `campaignList`、`loadBoard`（Task 3）；`ranked`、`pairCell`、`pairGames`、`replayHref`、`previewHref`、`pct`（Task 2）。
- Produces: 页面 `?mode=board[&campaign=<名>][&set=own|generic]`。

页面结构（从上到下）：

1. **标题与切换**：战役名；"自带 AI（主分）/ 通用 AI（只比招式）"两个切换按钮（改 `set` 参数）。不带 `campaign` 时列出 `campaignList()` 的链接；只有一个时直接打开它。
2. **主分表**：参赛配置、宿主 / 模型、作品数、平均得分率、95% 区间、仅跨模型。来源是 `board.models[set]`；通用 AI 未运行时显示"未运行"。表下固定一句说明："区间以作品为单位重抽（两层自助法）；作品数少时区间很宽，这是如实反映。"
3. **作品卡**：按 `ranked(board, set)` 排序。每张卡显示名次、名字、作品键、参赛配置（锚点写"锚点"）、哈希前 12 位，以及两种模式的得分率（当前模式加粗）。卡上有"看外形"链接（`previewHref`）。
4. **对阵矩阵**：行、列都按 `ranked` 排序；格子显示 `pairCell(row, col)` 的得分率（`score / played`），背景色按得分率在红（0%）到绿（100%）之间插值；对角线留空。点格子在矩阵下方打开**换边对局**面板。
5. **换边对局面板**：标题"A vs B"。分两列，"A 当 P1"和"B 当 P1"（`pairGames`）；每行是起始距离、种子、胜者名或"平局"、局分 `wins`，以及"看回放"链接（`replayHref`）。
6. **分项分表**：`board.sub` 的有效报名率、默认人偶、失败构建、输入 / 输出 token、调参增益；成本栏在 `pricingSource` 为 null 时写"无价目表"。

- [ ] **Step 1: 容器与样式**

`index.html` 在 `<div id="replay" hidden>` 之前加 `<main id="board" hidden></main>`。

`style.css` 末尾加：

```css
body[data-mode="board"] { overflow: auto; background: #111; }
body[data-mode="board"] #view, body[data-mode="board"] #hud, body[data-mode="board"] #help, body[data-mode="board"] #seed { display: none; }
#board { max-width: 1200px; margin: 0 auto; padding: 24px; color: #ddd; font: 14px/1.5 system-ui, sans-serif; }
#board h1 { font-size: 22px; margin: 0 0 8px; }
#board h2 { font-size: 16px; margin: 28px 0 8px; }
#board table { border-collapse: collapse; width: 100%; }
#board th, #board td { border-bottom: 1px solid #333; padding: 4px 8px; text-align: left; }
#board .note { color: #999; font-size: 12px; }
#board .tabs a { margin-right: 12px; color: #9cf; }
#board .tabs a.cur { color: #fff; font-weight: bold; text-decoration: none; }
#board .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }
#board .card { border: 1px solid #333; border-radius: 6px; padding: 10px; background: #1a1a1a; }
#board .card .rank { color: #fc6; font-weight: bold; margin-right: 6px; }
#board .card .key, #board .card .hash { color: #888; font-size: 12px; word-break: break-all; }
#board .matrix td { text-align: center; cursor: pointer; min-width: 44px; color: #000; }
#board .matrix td.self { background: #222; cursor: default; }
#board .matrix th.col { writing-mode: vertical-rl; font-weight: normal; }
#board a { color: #9cf; }
#board-back { display: inline-block; margin-bottom: 6px; color: #9cf; }
```

- [ ] **Step 2: 实现 `board-ui.ts`**

```ts
import type { Board, BoardMode, BoardWork } from '@arena/eval';
import { pairCell, pairGames, pct, previewHref, ranked, replayHref } from './board-model';
import { campaignList, loadBoard } from './load';

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const heat = (r: number) => `hsl(${Math.round(r * 120)}, 55%, 55%)`;
const who = (w: BoardWork) => (w.kind === 'anchor' ? '锚点' : esc(w.contestant ?? ''));
const signed = (x: number | null) => (x === null ? '—' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)} 个百分点`);

function modelTable(board: Board, set: BoardMode): string {
  const rows = board.models[set];
  if (!rows) return '<p>通用 AI 循环赛未运行。</p>';
  const info = new Map(board.contestants.map(c => [c.id, `${c.host} / ${c.model}${c.effort ? `（${c.effort}）` : ''}`]));
  return `<table><tr><th>参赛配置</th><th>宿主 / 模型</th><th>作品数</th><th>平均得分率</th><th>95% 区间</th><th>仅跨模型</th></tr>${
    rows.map(m => `<tr><td>${esc(m.contestant)}</td><td>${esc(info.get(m.contestant) ?? '')}</td><td>${m.works}</td><td><b>${pct(m.mean)}</b></td><td>${m.ci ? `${pct(m.ci[0])} – ${pct(m.ci[1])}` : '—'}</td><td>${pct(m.crossModelMean)}</td></tr>`).join('')
  }</table><p class="note">区间以作品为单位重抽（两层自助法）；作品数少时区间很宽，这是如实反映。</p>`;
}

function cards(board: Board, set: BoardMode, campaign: string): string {
  return `<div class="cards">${ranked(board, set).map((w, i) => `<div class="card">
    <div><span class="rank">#${i + 1}</span><b>${esc(w.name)}</b></div>
    <div class="key">${esc(w.key)}</div>
    <div>${who(w)}${w.attempt ? ` · 第 ${w.attempt} 次` : ''}</div>
    <div>自带 AI ${set === 'own' ? `<b>${pct(w.own.rate)}</b>` : pct(w.own.rate)} · 通用 AI ${set === 'generic' ? `<b>${pct(w.generic?.rate)}</b>` : pct(w.generic?.rate)}</div>
    <div class="hash">${w.hash ? `哈希 ${esc(w.hash.slice(0, 12))}` : ''}</div>
    <a href="${previewHref(campaign, w.entryId)}">看外形</a>
  </div>`).join('')}</div>`;
}

function matrix(board: Board, set: BoardMode): string {
  const ws = ranked(board, set);
  const head = `<tr><th></th>${ws.map(w => `<th class="col">${esc(w.name)}</th>`).join('')}</tr>`;
  const body = ws.map(a => `<tr><th>${esc(a.name)}</th>${ws.map(b => {
    if (a.key === b.key) return '<td class="self"></td>';
    const c = pairCell(board, set, a.key, b.key);
    const r = c.played ? c.score / c.played : 0;
    return `<td data-a="${esc(a.key)}" data-b="${esc(b.key)}" style="background:${heat(r)}" title="${esc(a.name)} 对 ${esc(b.name)}：${c.score}/${c.played}">${c.played ? Math.round(r * 100) : ''}</td>`;
  }).join('')}</tr>`).join('');
  return `<table class="matrix">${head}${body}</table><p class="note">格子 = 行作品对列作品的得分率（两边各打，胜 1、平 0.5）。点格子看换边对局。</p><div id="pair"></div>`;
}

function pairPanel(board: Board, set: BoardMode, campaign: string, a: string, b: string): string {
  const name = (k: string) => board.works.find(w => w.key === k)?.name ?? k;
  const g = pairGames(board, set, a, b);
  const list = (ms: typeof g.aAsP1) => `<table><tr><th>起始距离</th><th>种子</th><th>胜者</th><th>局分</th><th></th></tr>${ms.map(m =>
    `<tr><td>${m.startX}</td><td>${m.seed}</td><td>${m.winner === null ? '平局' : esc(name(m.winner === 0 ? m.p1 : m.p2))}</td><td>${m.wins[0]} : ${m.wins[1]}</td><td><a href="${replayHref(campaign, set, m.index)}">看回放</a></td></tr>`).join('')}</table>`;
  return `<h2>${esc(name(a))} vs ${esc(name(b))}</h2><div class="cards"><div><h3>${esc(name(a))} 当 P1</h3>${list(g.aAsP1)}</div><div><h3>${esc(name(b))} 当 P1</h3>${list(g.bAsP1)}</div></div>`;
}

function subTable(board: Board): string {
  return `<table><tr><th>参赛配置</th><th>尝试</th><th>报名</th><th>有效报名率</th><th>默认人偶</th><th>失败构建</th><th>输入 token</th><th>输出 token</th><th>成本</th><th>调参增益</th></tr>${
    board.sub.map(s => `<tr><td>${esc(s.contestant)}</td><td>${s.attempts}</td><td>${s.submitted}</td><td>${pct(s.validRate)}</td><td>${pct(s.defaultBodyRate)}</td><td>${s.failedBuilds}</td><td>${s.tokens.input}</td><td>${s.tokens.output}</td><td>${s.costUsd === null ? (board.pricingSource ? '—' : '无价目表') : `$${s.costUsd.toFixed(2)}`}</td><td>${signed(s.tuningGain)}</td></tr>`).join('')
  }</table>`;
}

export async function startBoard(q: URLSearchParams): Promise<void> {
  document.body.dataset.mode = 'board';
  const root = document.getElementById('board')!;
  root.hidden = false;
  let campaign = q.get('campaign');
  if (!campaign) {
    const list = await campaignList();
    if (list.length !== 1) {
      root.innerHTML = `<h1>战役</h1><ul>${list.map(n => `<li><a href="?${new URLSearchParams({ mode: 'board', campaign: n })}">${esc(n)}</a></li>`).join('')}</ul>`;
      return;
    }
    campaign = list[0]!;
  }
  const board = await loadBoard(campaign);
  const set: BoardMode = q.get('set') === 'generic' ? 'generic' : 'own';
  const tab = (s: BoardMode, label: string) => `<a class="${s === set ? 'cur' : ''}" href="?${new URLSearchParams({ mode: 'board', campaign: campaign!, set: s })}">${label}</a>`;
  root.innerHTML = `<h1>${esc(board.name)}</h1>
    <div class="tabs">${tab('own', '自带 AI（主分）')}${tab('generic', '通用 AI（只比招式）')}</div>
    <h2>主分</h2>${modelTable(board, set)}
    <h2>作品</h2>${cards(board, set, campaign)}
    <h2>对阵</h2>${board.matches[set] ? matrix(board, set) : '<p>通用 AI 循环赛未运行。</p>'}
    <h2>分项分</h2>${subTable(board)}`;
  root.querySelector('.matrix')?.addEventListener('click', e => {
    const td = (e.target as HTMLElement).closest('td[data-a]') as HTMLElement | null;
    if (!td) return;
    root.querySelector('#pair')!.innerHTML = pairPanel(board, set, campaign!, td.dataset.a!, td.dataset.b!);
  });
}
```


- [ ] **Step 3: 浏览器检查**

`pnpm arena` 运行中，打开 `http://127.0.0.1:5190/?mode=board&campaign=p2-first`：

1. 主分表：deepseek@claude `41.1%`、区间 `23.9% – 67.5%`；grok-4.6@grok `38.6%`、`20.6% – 61.1%`（与 `docs/eval/p2-first.md` 一致）。
2. 作品卡 11 张，第一名是空蝉（85.0%）；两张"丝影狐 / 绛纱狐"卡的作品键不同。
3. 点矩阵里 绛纱狐 × 丝影狐 的格子：面板出现两列，"当 P1"各 6 场（2 个起始距离 × 3 个种子）；点一条"看回放"，回放页 `✓ 回放校验一致`，点"← 返回"回到排名页。
4. 切到"通用 AI"：主分表有两行，作品卡第一名是诱影狐（74.2%）。
5. 控制台没有报错（`read_console_messages` onlyErrors）。
6. 截一张排名页的图，留作报告附件。

- [ ] **Step 4: 提交**

Run: `pnpm test`
Expected: 全部 PASS。

```bash
git add apps/arena/src/board-ui.ts apps/arena/index.html apps/arena/src/style.css
git commit -m "feat(arena): leaderboard page — model scores with CI, work cards, pair matrix, side-swapped games with replay links, sub-scores"
```

---

### Task 5: 文档与收尾

**Files:**
- Modify: `apps/arena/README.md`、`eval/README.md`、`docs/eval/p2-first.md`、`docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§10）

- [ ] **Step 1: 文档**

- `apps/arena/README.md` "模式"一节加：
  - `?mode=board&campaign=p2-first`：战役排名页（需先 `pnpm eval publish eval/campaigns/p2-first.json`）。`set=generic` 切到通用 AI 成绩。
  - `?mode=replay&campaign=<名>&set=own|generic&match=<index>`：战役里的一场回放，两边按作品键对上角色。
  - `?mode=preview&campaign=<名>&p1=<entryId>`：看战役作品的外形。
- `eval/README.md` 的命令列表加 `pnpm eval publish <配置文件> [--out <目录>]`，说明输出布局（照 Task 1 Interfaces 的"磁盘布局"）。
- `docs/eval/p2-first.md` 文首命令块末尾加 `pnpm eval publish eval/campaigns/p2-first.json`，并加一句："网页：`pnpm arena` 后打开 `http://127.0.0.1:5190/?mode=board&campaign=p2-first`。"
- spec §10 P2 分期段落末尾补："P2d-3（2026-11-29）：排名页 `?mode=board`，数据由 `pnpm eval publish` 导出；P2 的通过条件已全部满足（首次战役见 `docs/eval/p2-first.md`）。"

- [ ] **Step 2: 全量回归并提交**

Run: `pnpm test`
Expected: 全部 PASS。

```bash
git add apps/arena/README.md eval/README.md docs/eval/p2-first.md docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md
git commit -m "docs: leaderboard page and eval publish; P2 pass conditions met"
```

- [ ] **Step 3: STOP — 请用户看页面**

把排名页截图和链接给用户，请用户亲自打开看一遍。之后做全分支终审（`git merge-base main HEAD` 起算）。**合并到 `main` 需要用户确认。**

---

## 不在本计划内（留给 P3）

- 作品卡的统一机位缩略图、`DESIGN.md` 设计说明对照、逐帧分析页（spec §7、§10 P3 观战页）。
- 美术盲评页、"谁更会打"赛制、回合间教练赛道。
- 把排名页部署到公网（目前只在本机 Vite 下看）。
