# P3c 美术盲评 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 回答 spec §8.3 的"谁的角色更好看、更好读？"：隐去模型名、统一机位，两两盲比，按"外形更好看""招式更好读"两项分别出分，单独成榜，不与主分混合。

**Architecture:**
1. **评审方式**（用户 2026-11-29 裁定，关闭 spec §11 开放问题 4）：本期只做**人工盲评，单人评审**（用户自己）。VLM 评审以后单独一步（付费，届时再确认）。
2. **盲评集**：新命令 `pnpm eval blind <配置>` 从战役**最新发布版本**里取作品，发布到 `public/campaigns/<名>/blind/<别名>/`。别名 = `sha256("blind:" + 作品哈希)` 的前 12 位，页面上看不出是谁的作品；只拷渲染需要的文件（`fighter.glb`、`frames.json`、`anim.json`、`moves.json`、`fx.json`），不拷 `manifest.json`（名字、作者）、`DESIGN.md`、`brain.js`。用了默认人偶的作品不参加（spec D9："不进美术榜"）。
3. **盲评页** `?mode=blind&campaign=<名>`：同一个场景里左右并排两件作品（A / B，左右随机），两种看法——"外形"：两者同步转台展示待机姿势；"招式"：选一个招式槽，两者同时从侧面循环播放。两个问题各三档（A 更好 / 差不多 / B 更好）。下一对总挑被比较次数最少的一对。投票存在浏览器 `localStorage`，可导出 / 导入 JSON。
4. **出分**：新命令 `pnpm eval art <配置> [--votes eval/art/<名>.json]`：按 Bradley–Terry（MM 迭代；平局各半胜；每件作品与一个强度为 1 的虚拟对手各记一场平局，避免全胜全负发散）算两项评分（1000 = 虚拟平均对手，差 400 分 ≈ 10 倍强度），自助法给 95% 区间，并按模型聚合（锚点不计入模型）。结果写到 `public/campaigns/<名>/art.json`，排名页新增"美术盲评"一节。投票文件 `eval/art/<名>.json` 由用户导出后提交进 git，作为可复核的原始记录。
5. 不调用任何付费模型；不改对局、评分口径与版本化发布。

**Tech Stack:** TypeScript、Vitest、Vite 7、Babylon.js 8、zod。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§4.5 默认人偶、§8.3 评测协议与"美术盲评单独列出"、§11 开放问题 4）。上一份计划：`docs/plans/2026-11-29-p3b-spectator.md`。

## Global Constraints

- 不改 `packages/sim`、`packages/spec/src/schema.ts`、`packages/spec/src/balance.ts`、`REACTION_DELAY`。
- 不改主分口径（`score.ts` 只读，只复用其中的 `seededRandom`）；不改 `publish.ts` 的版本化发布与赛果 id。美术评分**不进** `board.json`、不进赛果 id。
- 不调用任何付费模型；本计划没有付费步骤。
- **不替用户投票**：开发与检查中产生的测试投票只能留在临时目录或预览浏览器里，检查完清空；不提交任何投票文件。`eval/art/` 下的真实投票由用户自己导出、提交。
- 不提交 `docs/project-memory/`、`eval/tasks/private/`、`runs/`、`apps/arena/public/` 下的生成物。
- 合并到 `main`、推送都需要用户确认。
- 在 worktree 里开发，不切主检出的分支。
- 所有界面文字用中文。
- **换行符**：仓库文件是 LF。脚本改文件时用 `newline=''` 或二进制读写；需要 `\n`、U+2028 之类转义的地方用编辑器工具写，不要经过 shell heredoc + Python 字符串两层转义（P3a、P3b 都在这里出过错）。提交前 `git ls-files --eol` 确认 `i/lf`。

## Review Focus

1. **盲性**：盲评页与盲评集里不能出现模型名、宿主、作品名、作品键、`entryId`（它含参赛配置名）。预期：`blind/index.json` 与每个别名目录里只有别名和渲染文件；页面标签只写"A""B"。（Task 1 测试 `盲评集里没有任何可识别信息`；Task 6 浏览器检查）
2. **盲评集重新生成后旧投票失效**：作品集合变了（新版本多了作品）时，旧投票里的别名可能不在新集合里。预期：`pnpm eval art` 报出不认识的别名并说明原因，而不是静默丢票。（Task 2 测试 `投票里有不认识的作品：报错`）
3. **票很少或一边倒**：只有几票、某件作品全胜。预期：评分有限、不出现 Infinity/NaN；没有票的作品评分 1000、区间为 null，并标"未被比较"。（Task 2 测试）
4. **一件作品缺某个招式槽**：在"招式"视图选了只有一方有的槽。预期：缺的一方显示待机姿势并标"没有这个招式"，不报错。（Task 4 实现；Task 6 浏览器检查）
5. **导入别的战役的投票或坏文件**：预期：拒绝并说明，不覆盖已有投票；重复导入同一文件不产生重复票。（Task 3 测试）

---

## 文件结构

| 文件 | 职责 |
|---|---|
| `packages/eval/src/blind.ts`（新） | `blindAlias`、`blindWorks`、`prepareBlind` |
| `packages/eval/src/art.ts`（新） | 投票文件格式、`bradleyTerry`、`artScores` |
| `packages/eval/src/cli.ts`、`index.ts`（改） | `blind`、`art` 子命令；导出 |
| `packages/eval/test/blind.test.ts`、`art.test.ts`（新） | 测试 |
| `apps/arena/src/blind-model.ts`（新） | 选对、进度、投票存取与导入导出（纯函数） |
| `apps/arena/test/blind-model.test.ts`（新） | 测试 |
| `apps/arena/src/blind-ui.ts`（新） | 盲评页 |
| `apps/arena/src/main.ts`、`index.html`、`style.css`（改） | `blind` 模式与面板 |
| `apps/arena/src/load.ts`、`board-ui.ts`（改） | 读 `art.json`；排名页"美术盲评"一节 |
| `eval/README.md`、`apps/arena/README.md`、spec §10/§11（改） | 文档 |

---

### Task 1: 盲评集

**Files:**
- Create: `packages/eval/src/blind.ts`、`packages/eval/test/blind.test.ts`
- Modify: `packages/eval/src/index.ts`、`packages/eval/src/cli.ts`

**Interfaces:**
- Consumes: `Board`、`BoardWork`、`VersionEntry`（`publish.ts`，类型）。
- Produces（Task 2、4 依赖）：
  ```ts
  blindAlias(hash: string): string   // 12 位小写十六进制
  interface BlindEntry { id: string; files: string[]; base: string }   // 与前端 FighterEntry 同形
  interface BlindPick { alias: string; work: BoardWork }
  blindWorks(board: Board): { picked: BlindPick[]; excluded: { key: string; reason: string }[] }
  prepareBlind(publicDir: string, name: string): { v: number; entries: BlindEntry[]; excluded: { key: string; reason: string }[] }
  ```
  磁盘：`public/campaigns/<名>/blind/index.json`（`BlindEntry[]`，按别名排序）与 `blind/<别名>/`。

- [ ] **Step 1: 写失败的测试** `packages/eval/test/blind.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blindAlias, blindWorks, prepareBlind } from '../src/blind';

interface W { key: string; entryId: string; hash: string | null; defaultBody?: boolean | null; fx?: boolean }
const W1: W = { key: 'deepseek@claude/t/a1', entryId: 'deepseek-claude-t-a1', hash: 'h1', defaultBody: false, fx: true };
const W2: W = { key: 'grok-4.6@grok/t/a1', entryId: 'grok-4.6-grok-t-a1', hash: 'h2', defaultBody: false };
const W3: W = { key: 'grok-4.6@grok/t/a2', entryId: 'grok-4.6-grok-t-a2', hash: 'h3', defaultBody: true };
const W4: W = { key: 'anchor/x', entryId: 'anchor-x', hash: null };

/** 一个只有盲评需要的字段的"已发布战役"：v1 只有 W1，v2 是全部 */
function published(works: W[] = [W1, W2, W3, W4]) {
  const pub = mkdtempSync(join(tmpdir(), 'blind-'));
  const root = join(pub, 'campaigns', 'c1');
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, 'versions.json'), JSON.stringify([{ v: 1, id: 'a', publishedAt: '', publisher: null }, { v: 2, id: 'b', publishedAt: '', publisher: null }]));
  const write = (v: number, ws: W[]) => {
    const dir = join(root, `v${v}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'board.json'), JSON.stringify({ version: 2, name: 'c1', works: ws.map(w => ({ key: w.key, entryId: w.entryId, hash: w.hash, defaultBody: w.defaultBody, name: `secret-${w.entryId}` })) }));
    for (const w of ws) {
      const f = join(dir, 'fighters', w.entryId);
      mkdirSync(f, { recursive: true });
      for (const n of ['fighter.glb', 'frames.json', 'anim.json', 'moves.json']) writeFileSync(join(f, n), `${n} ${w.key}`);
      writeFileSync(join(f, 'manifest.json'), JSON.stringify({ name: 'secret', author: { model: 'deepseek', host: 'claude' } }));
      writeFileSync(join(f, 'DESIGN.md'), 'secret design');
      writeFileSync(join(f, 'brain.js'), 'secret brain');
      if (w.fx) writeFileSync(join(f, 'fx.json'), '{}');
    }
  };
  write(1, [W1]);
  write(2, works);
  return { pub, root };
}

describe('blindAlias', () => {
  it('由作品哈希派生：同一哈希同一别名，不同哈希不同别名，12 位十六进制', () => {
    expect(blindAlias('h1')).toMatch(/^[0-9a-f]{12}$/);
    expect(blindAlias('h1')).toBe(blindAlias('h1'));
    expect(blindAlias('h1')).not.toBe(blindAlias('h2'));
  });
});

describe('prepareBlind', () => {
  it('取最新版本；排除默认人偶与没有哈希的作品并说明原因', () => {
    const { pub } = published();
    const r = prepareBlind(pub, 'c1');
    expect(r.v).toBe(2);
    expect(r.entries.map(e => e.id).sort()).toEqual([blindAlias('h1'), blindAlias('h2')].sort());
    expect(r.excluded).toEqual([
      { key: W3.key, reason: '使用默认人偶（不进美术榜，spec D9）' },
      { key: W4.key, reason: '没有作品哈希' },
    ]);
  });

  it('盲评集里没有任何可识别信息：只有别名和渲染文件', () => {
    const { pub, root } = published();
    const r = prepareBlind(pub, 'c1');
    const index = readFileSync(join(root, 'blind', 'index.json'), 'utf8');
    for (const s of ['deepseek', 'grok', 'claude', 'secret', 'anchor', 't/a1', 'a1']) expect(index).not.toContain(s);
    for (const e of r.entries) {
      expect(e.base).toBe(`/campaigns/c1/blind/${e.id}/`);
      const files = readdirSync(join(root, 'blind', e.id)).sort();
      expect(files.filter(f => !['anim.json', 'fighter.glb', 'frames.json', 'fx.json', 'moves.json'].includes(f))).toEqual([]);
    }
    const a1 = r.entries.find(e => e.id === blindAlias('h1'))!;
    expect(a1.files).toEqual(['fx.json']);
    expect(readFileSync(join(root, 'blind', a1.id, 'fighter.glb'), 'utf8')).toBe(`fighter.glb ${W1.key}`);
    expect(r.entries.find(e => e.id === blindAlias('h2'))!.files).toEqual([]);
  });

  it('重新生成：整体替换旧的盲评集，不留旧别名目录与临时目录', () => {
    const { pub, root } = published();
    mkdirSync(join(root, 'blind', 'stale'), { recursive: true });
    prepareBlind(pub, 'c1');
    expect(existsSync(join(root, 'blind', 'stale'))).toBe(false);
    expect(readdirSync(root).filter(f => f.startsWith('.tmp'))).toEqual([]);
  });

  it('还没发布：报错', () => {
    expect(() => prepareBlind(mkdtempSync(join(tmpdir(), 'nopub-')), 'c1')).toThrow(/还没有发布/);
  });

  it('两件作品哈希相同（别名冲突）：报错', () => {
    const { pub } = published([W1, { ...W2, hash: 'h1' }]);
    expect(() => prepareBlind(pub, 'c1')).toThrow(/别名重复/);
  });
});

describe('blindWorks', () => {
  it('没有 defaultBody 字段的旧版本 board：照常参加', () => {
    const r = blindWorks({ works: [{ key: 'k', entryId: 'e', hash: 'h' }] } as never);
    expect(r.picked.map(p => p.alias)).toEqual([blindAlias('h')]);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run packages/eval/test/blind.test.ts`
Expected: FAIL —— 找不到 `../src/blind`。

- [ ] **Step 3: 实现** `packages/eval/src/blind.ts`

```ts
import { createHash, randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Board, BoardWork, VersionEntry } from './publish';

/** 盲评用的作品别名：由作品哈希派生，页面上看不出是谁的作品；出分时按同一规则反查 */
export const blindAlias = (hash: string) => createHash('sha256').update(`blind:${hash}`).digest('hex').slice(0, 12);

export interface BlindEntry { id: string; files: string[]; base: string }
export interface BlindPick { alias: string; work: BoardWork }

/** 只拷渲染需要的文件：不拷 manifest（名字、作者）、DESIGN.md、brain.js */
const BLIND_FILES = ['fighter.glb', 'frames.json', 'anim.json', 'moves.json'];
const BLIND_OPTIONAL = ['fx.json'];
const readJson = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;

/** 参加盲评的作品：有作品哈希、没用默认人偶（spec D9）。别名重复时报错 */
export function blindWorks(board: Board): { picked: BlindPick[]; excluded: { key: string; reason: string }[] } {
  const picked: BlindPick[] = [];
  const excluded: { key: string; reason: string }[] = [];
  for (const w of board.works) {
    if (!w.hash) { excluded.push({ key: w.key, reason: '没有作品哈希' }); continue; }
    if (w.defaultBody === true) { excluded.push({ key: w.key, reason: '使用默认人偶（不进美术榜，spec D9）' }); continue; }
    picked.push({ alias: blindAlias(w.hash), work: w });
  }
  const seen = new Set<string>();
  for (const p of picked) {
    if (seen.has(p.alias)) throw new Error(`盲评别名重复（${p.alias}）：有两件作品的哈希相同`);
    seen.add(p.alias);
  }
  return { picked, excluded };
}

/** 读战役最新发布的版本 */
export function latestBoard(publicDir: string, name: string): { v: number; dir: string; board: Board } {
  const root = join(publicDir, 'campaigns', name);
  const vf = join(root, 'versions.json');
  if (!existsSync(vf)) throw new Error(`战役 ${name} 还没有发布：先运行 pnpm eval publish eval/campaigns/${name}.json`);
  const v = Math.max(...readJson<VersionEntry[]>(vf).map(e => e.v));
  const dir = join(root, `v${v}`);
  return { v, dir, board: readJson<Board>(join(dir, 'board.json')) };
}

/** 从最新发布的版本生成盲评集 public/campaigns/<名>/blind/（整体替换；先写临时目录再改名） */
export function prepareBlind(publicDir: string, name: string): { v: number; entries: BlindEntry[]; excluded: { key: string; reason: string }[] } {
  const { v, dir, board } = latestBoard(publicDir, name);
  const { picked, excluded } = blindWorks(board);
  const root = join(publicDir, 'campaigns', name);
  const tmp = join(root, `.tmp-blind-${process.pid}-${randomUUID().slice(0, 8)}`);
  const entries: BlindEntry[] = [];
  try {
    for (const p of picked) {
      const src = join(dir, 'fighters', p.work.entryId);
      const dst = join(tmp, p.alias);
      mkdirSync(dst, { recursive: true });
      for (const f of BLIND_FILES) copyFileSync(join(src, f), join(dst, f));
      const files = BLIND_OPTIONAL.filter(f => existsSync(join(src, f)));
      for (const f of files) copyFileSync(join(src, f), join(dst, f));
      entries.push({ id: p.alias, files, base: `/campaigns/${name}/blind/${p.alias}/` });
    }
    entries.sort((a, b) => a.id.localeCompare(b.id));
    mkdirSync(tmp, { recursive: true });
    writeFileSync(join(tmp, 'index.json'), JSON.stringify(entries));
    rmSync(join(root, 'blind'), { recursive: true, force: true });
    renameSync(tmp, join(root, 'blind'));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  return { v, entries, excluded };
}
```

`packages/eval/src/index.ts` 末尾加 `export * from './blind';`

`packages/eval/src/cli.ts`：
- USAGE 里加一行 `  pnpm eval blind <配置文件> [--out apps/arena/public]`。
- 导入 `import { prepareBlind } from './blind';`
- 在 `publish` 分支之后加：
  ```ts
  if (cmd === 'blind' && file) {
    const cfg = loadCampaign(file);
    const publicDir = values.out ?? join(REPO_ROOT, 'apps', 'arena', 'public');
    const r = prepareBlind(publicDir, cfg.name);
    console.log(`盲评集：${cfg.name} v${r.v}，${r.entries.length} 件作品${r.excluded.length ? `；不参加：${r.excluded.map(e => `${e.key}（${e.reason}）`).join('、')}` : ''}
  打开 http://127.0.0.1:5190/?mode=blind&campaign=${encodeURIComponent(cfg.name)}`);
    return 0;
  }
  ```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run packages/eval/test/blind.test.ts` 和 `pnpm typecheck`
Expected: PASS，无类型错误。

- [ ] **Step 5: 提交**

```bash
git add packages/eval/src/blind.ts packages/eval/test/blind.test.ts packages/eval/src/index.ts packages/eval/src/cli.ts
git ls-files --eol packages/eval/src/blind.ts packages/eval/test/blind.test.ts   # i/lf
git commit -m "feat(eval): blind review set — works from the latest published version under hash-derived aliases, render files only, default-body works excluded"
```

---

### Task 2: 投票格式与出分

**Files:**
- Create: `packages/eval/src/art.ts`、`packages/eval/test/art.test.ts`
- Modify: `packages/eval/src/index.ts`、`packages/eval/src/cli.ts`

**Interfaces:**
- Consumes: `seededRandom`（`score.ts`）；`blindWorks`、`latestBoard`（Task 1）。
- Produces（Task 3、5 依赖）：
  ```ts
  type Choice = 'a' | 'b' | 'tie'
  type Criterion = 'looks' | 'read'
  interface Vote { a: string; b: string; looks: Choice; read: Choice; at: string }   // a = 左边那件的别名
  interface VotesFile { version: 1; campaign: string; votes: Vote[] }
  parseVotes(raw: unknown): VotesFile        // zod 校验，失败抛中文错误
  bradleyTerry(ids: string[], cmp: { a: string; b: string; result: Choice }[], iterations?: number): Map<string, number>
  interface ArtWork { alias: string; key: string; name: string; contestant: string | null; rating: number; ci: [number, number] | null; wins: number; losses: number; ties: number }
  interface ArtModel { contestant: string; works: number; mean: number; ci: [number, number] | null }
  interface ArtCriterion { works: ArtWork[]; models: ArtModel[] }
  interface ArtResult { version: 1; campaign: string; boardVersion: number; votes: number; rater: 'single'; criteria: Record<Criterion, ArtCriterion>; excluded: { key: string; reason: string }[] }
  artScores(works: { alias: string; key: string; name: string; contestant: string | null }[], votes: Vote[], o: { iterations: number; seed: number }): Record<Criterion, ArtCriterion>
  ```
  磁盘：`public/campaigns/<名>/art.json`（`ArtResult`）。

- [ ] **Step 1: 写失败的测试** `packages/eval/test/art.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { artScores, bradleyTerry, parseVotes, type Vote } from '../src/art';

const v = (a: string, b: string, looks: Vote['looks'], read: Vote['read'] = 'tie'): Vote => ({ a, b, looks, read, at: '2026-11-29T00:00:00Z' });
const W = [
  { alias: 'x1', key: 'A/t/a1', name: '甲', contestant: 'A' },
  { alias: 'x2', key: 'A/t/a2', name: '乙', contestant: 'A' },
  { alias: 'y1', key: 'B/t/a1', name: '丙', contestant: 'B' },
  { alias: 'z', key: 'anchor/z', name: '锚', contestant: null },
];
const O = { iterations: 200, seed: 7 };

describe('bradleyTerry', () => {
  it('没有比较：全部 1000', () => {
    expect([...bradleyTerry(['a', 'b'], []).values()]).toEqual([1000, 1000]);
  });
  it('互有胜负或只有平局：相等', () => {
    const r = bradleyTerry(['a', 'b'], [{ a: 'a', b: 'b', result: 'a' }, { a: 'b', b: 'a', result: 'a' }]);
    expect(r.get('a')).toBeCloseTo(r.get('b')!, 6);
    const t = bradleyTerry(['a', 'b'], [{ a: 'a', b: 'b', result: 'tie' }]);
    expect(t.get('a')).toBeCloseTo(1000, 6);
  });
  it('一边倒：有限，胜者 > 1000 > 负者，且关于 1000 对称', () => {
    const r = bradleyTerry(['a', 'b'], [1, 2, 3].map(() => ({ a: 'a', b: 'b', result: 'a' as const })));
    expect(Number.isFinite(r.get('a')!)).toBe(true);
    expect(r.get('a')!).toBeGreaterThan(1000);
    expect(r.get('b')!).toBeLessThan(1000);
    expect(r.get('a')! - 1000).toBeCloseTo(1000 - r.get('b')!, 6);
  });
  it('传递：a > b > c', () => {
    const r = bradleyTerry(['a', 'b', 'c'], [{ a: 'a', b: 'b', result: 'a' }, { a: 'b', b: 'c', result: 'a' }, { a: 'a', b: 'c', result: 'a' }]);
    expect(r.get('a')!).toBeGreaterThan(r.get('b')!);
    expect(r.get('b')!).toBeGreaterThan(r.get('c')!);
  });
});

describe('artScores', () => {
  const votes = [v('x1', 'y1', 'a', 'b'), v('y1', 'x2', 'b', 'a'), v('x1', 'x2', 'a', 'tie')];
  it('两项分别出分；胜负平按左右换算到每件作品；没被比较的作品 1000、区间 null', () => {
    const r = artScores(W, votes, O);
    const x1 = r.looks.works.find(w => w.alias === 'x1')!;
    expect(x1).toMatchObject({ key: 'A/t/a1', wins: 2, losses: 0, ties: 0 });
    // 好读：x1 vs y1 选 b（y1 胜），y1 vs x2 选 a（y1 胜），x1 vs x2 平
    expect(r.read.works.find(w => w.alias === 'y1')).toMatchObject({ wins: 2, losses: 0, ties: 0 });
    expect(r.read.works.find(w => w.alias === 'x2')).toMatchObject({ wins: 0, losses: 1, ties: 1 });
    const z = r.looks.works.find(w => w.alias === 'z')!;
    expect(z).toMatchObject({ rating: 1000, ci: null, wins: 0, losses: 0, ties: 0 });
    expect(r.looks.works.map(w => w.rating)).toEqual([...r.looks.works.map(w => w.rating)].sort((a, b) => b - a));
  });
  it('按模型聚合：只算参赛作品（锚点不计）', () => {
    const r = artScores(W, votes, O);
    expect(r.looks.models.map(m => m.contestant).sort()).toEqual(['A', 'B']);
    const a = r.looks.models.find(m => m.contestant === 'A')!;
    const ws = r.looks.works.filter(w => w.contestant === 'A');
    expect(a.works).toBe(2);
    expect(a.mean).toBeCloseTo((ws[0]!.rating + ws[1]!.rating) / 2, 6);
  });
  it('同一种子结果相同；区间包含点估计', () => {
    const r1 = artScores(W, votes, O);
    expect(artScores(W, votes, O)).toEqual(r1);
    for (const w of r1.looks.works) if (w.ci) expect(w.ci[0] <= w.rating + 1e-9 && w.rating <= w.ci[1] + 1e-9).toBe(true);
  });
  it('投票里有不认识的作品：报错并提示盲评集可能重新生成过', () => {
    expect(() => artScores(W, [v('x1', 'gone', 'a')], O)).toThrow(/不认识.*gone.*重新生成/);
  });
  it('自己比自己：报错', () => {
    expect(() => artScores(W, [v('x1', 'x1', 'a')], O)).toThrow(/同一件作品/);
  });
});

describe('parseVotes', () => {
  it('合法文件通过；缺字段或选项不对时报中文错误', () => {
    expect(parseVotes({ version: 1, campaign: 'c', votes: [v('a', 'b', 'a')] }).votes).toHaveLength(1);
    expect(() => parseVotes({ version: 1, campaign: 'c', votes: [{ a: 'a', b: 'b', looks: 'left', read: 'a', at: '' }] })).toThrow(/投票文件格式不对/);
    expect(() => parseVotes({ votes: [] })).toThrow(/投票文件格式不对/);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run packages/eval/test/art.test.ts`
Expected: FAIL —— 找不到 `../src/art`。

- [ ] **Step 3: 实现** `packages/eval/src/art.ts`

```ts
import { z } from 'zod';
import { seededRandom } from './score';

export type Choice = 'a' | 'b' | 'tie';
export type Criterion = 'looks' | 'read';
export const CRITERIA: readonly Criterion[] = ['looks', 'read'];

const choice = z.enum(['a', 'b', 'tie']);
const voteSchema = z.object({ a: z.string().min(1), b: z.string().min(1), looks: choice, read: choice, at: z.string() }).strict();
const fileSchema = z.object({ version: z.literal(1), campaign: z.string().min(1), votes: z.array(voteSchema) }).strict();
export type Vote = z.infer<typeof voteSchema>;
export type VotesFile = z.infer<typeof fileSchema>;

export function parseVotes(raw: unknown): VotesFile {
  const r = fileSchema.safeParse(raw);
  if (!r.success) throw new Error(`投票文件格式不对：${r.error.issues.map(i => `${i.path.join('.') || '（根）'} ${i.message}`).join('；')}`);
  return r.data;
}

/**
 * Bradley–Terry 评分（MM 迭代）。平局各记半胜；每件作品与一个强度固定为 1 的虚拟对手各记一场平局，
 * 这样全胜 / 全负也有有限解，且评分以虚拟对手为 1000 分。评分 = 1000 + 400·log10(强度)。
 */
export function bradleyTerry(ids: string[], cmp: { a: string; b: string; result: Choice }[], iterations = 500): Map<string, number> {
  const idx = new Map(ids.map((id, i) => [id, i]));
  const n = ids.length;
  const wins = new Array<number>(n).fill(0.5);
  const games = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (const c of cmp) {
    const i = idx.get(c.a)!;
    const j = idx.get(c.b)!;
    games[i]![j]!++;
    games[j]![i]!++;
    if (c.result === 'a') wins[i]! += 1;
    else if (c.result === 'b') wins[j]! += 1;
    else { wins[i]! += 0.5; wins[j]! += 0.5; }
  }
  let p = new Array<number>(n).fill(1);
  for (let it = 0; it < iterations; it++) {
    p = p.map((pi, i) => {
      let d = 1 / (pi + 1);
      for (let j = 0; j < n; j++) if (games[i]![j]) d += games[i]![j]! / (pi + p[j]!);
      return wins[i]! / d;
    });
  }
  return new Map(ids.map((id, i) => [id, 1000 + 400 * Math.log10(p[i]!)]));
}

export interface ArtWork { alias: string; key: string; name: string; contestant: string | null; rating: number; ci: [number, number] | null; wins: number; losses: number; ties: number }
export interface ArtModel { contestant: string; works: number; mean: number; ci: [number, number] | null }
export interface ArtCriterion { works: ArtWork[]; models: ArtModel[] }
export interface ArtResult {
  version: 1; campaign: string; boardVersion: number; votes: number; rater: 'single';
  criteria: Record<Criterion, ArtCriterion>;
  excluded: { key: string; reason: string }[];
}

const pctl = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]!;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** 两项分别出分；区间按票重抽（自助法）；模型分 = 该模型参赛作品评分的平均（锚点不计） */
export function artScores(works: { alias: string; key: string; name: string; contestant: string | null }[], votes: Vote[], o: { iterations: number; seed: number }): Record<Criterion, ArtCriterion> {
  const ids = works.map(w => w.alias);
  const known = new Set(ids);
  for (const x of votes) {
    for (const id of [x.a, x.b]) if (!known.has(id)) throw new Error(`投票里有不认识的作品 ${id}：盲评集可能重新生成过（作品集合变了），旧投票需要重新评`);
    if (x.a === x.b) throw new Error(`投票里同一件作品自己比自己：${x.a}`);
  }
  const contestants = [...new Set(works.map(w => w.contestant).filter((c): c is string => c !== null))].sort();
  const out = {} as Record<Criterion, ArtCriterion>;
  for (const crit of CRITERIA) {
    const cmp = votes.map(x => ({ a: x.a, b: x.b, result: x[crit] }));
    const point = bradleyTerry(ids, cmp);
    const rnd = seededRandom(o.seed);
    const samples = new Map(ids.map(id => [id, [] as number[]]));
    const modelSamples = new Map(contestants.map(c => [c, [] as number[]]));
    if (cmp.length) {
      for (let k = 0; k < o.iterations; k++) {
        const re = cmp.map(() => cmp[Math.floor(rnd() * cmp.length)]!);
        const r = bradleyTerry(ids, re);
        for (const id of ids) samples.get(id)!.push(r.get(id)!);
        for (const c of contestants) modelSamples.get(c)!.push(mean(works.filter(w => w.contestant === c).map(w => r.get(w.alias)!)));
      }
    }
    const tally = (id: string) => {
      let wins = 0, losses = 0, ties = 0;
      for (const c of cmp) {
        if (c.a !== id && c.b !== id) continue;
        if (c.result === 'tie') ties++;
        else if ((c.result === 'a') === (c.a === id)) wins++;
        else losses++;
      }
      return { wins, losses, ties };
    };
    const ws: ArtWork[] = works.map(w => {
      const t = tally(w.alias);
      const played = t.wins + t.losses + t.ties > 0;
      const s = samples.get(w.alias)!;
      return { alias: w.alias, key: w.key, name: w.name, contestant: w.contestant, rating: point.get(w.alias)!, ci: played && s.length ? [pctl(s, 0.025), pctl(s, 0.975)] : null, ...t };
    }).sort((a, b) => b.rating - a.rating || a.key.localeCompare(b.key));
    const models: ArtModel[] = contestants.map(c => {
      const mine = ws.filter(w => w.contestant === c);
      const s = modelSamples.get(c)!;
      return { contestant: c, works: mine.length, mean: mean(mine.map(w => w.rating)), ci: s.length ? [pctl(s, 0.025), pctl(s, 0.975)] : null };
    });
    out[crit] = { works: ws, models };
  }
  return out;
}
```

（没被比较的作品在点估计里只有与虚拟对手的一场平局，评分恰为 1000。区间对它给 `null`。）

`packages/eval/src/index.ts` 末尾加 `export * from './art';`

`packages/eval/src/cli.ts`：
- USAGE 加 `  pnpm eval art <配置文件> [--votes eval/art/<名>.json] [--out apps/arena/public]`
- `parseArgs` 的 options 加 `votes: { type: 'string' }`。
- 导入 `import { artScores, parseVotes, type ArtResult } from './art';` 与 `import { blindWorks, latestBoard, prepareBlind } from './blind';`
- 在 `blind` 分支之后加：
  ```ts
  if (cmd === 'art' && file) {
    const cfg = loadCampaign(file);
    const publicDir = values.out ?? join(REPO_ROOT, 'apps', 'arena', 'public');
    const votesFile = values.votes ?? join(REPO_ROOT, 'eval', 'art', `${cfg.name}.json`);
    if (!existsSync(votesFile)) throw new Error(`没有投票文件 ${votesFile}：在盲评页导出投票后放到这里`);
    const votes = parseVotes(JSON.parse(readFileSync(votesFile, 'utf8')));
    if (votes.campaign !== cfg.name) throw new Error(`投票文件属于战役 ${votes.campaign}，不是 ${cfg.name}`);
    const { v, board } = latestBoard(publicDir, cfg.name);
    const { picked, excluded } = blindWorks(board);
    const works = picked.map(p => ({ alias: p.alias, key: p.work.key, name: p.work.name, contestant: p.work.contestant }));
    const criteria = artScores(works, votes.votes, { iterations: BOOTSTRAP_ITERATIONS, seed: BOOTSTRAP_SEED });
    const result: ArtResult = { version: 1, campaign: cfg.name, boardVersion: v, votes: votes.votes.length, rater: 'single', criteria, excluded };
    writeFileSync(join(publicDir, 'campaigns', cfg.name, 'art.json'), JSON.stringify(result));
    const line = (w: ArtResult['criteria']['looks']['works'][number]) => `  ${w.rating.toFixed(0).padStart(5)}  ${w.ci ? `[${w.ci[0].toFixed(0)}–${w.ci[1].toFixed(0)}]` : '未被比较'}  ${w.wins}胜${w.losses}负${w.ties}平  ${w.name}（${w.key}）`;
    console.log(`美术盲评：${cfg.name}（v${v}），${votes.votes.length} 票，单人评审
  外形：\n${criteria.looks.works.map(line).join('\n')}
  好读：\n${criteria.read.works.map(line).join('\n')}
  结果写在 ${join(publicDir, 'campaigns', cfg.name, 'art.json')}`);
    return 0;
  }
  ```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run packages/eval/test/art.test.ts` 和 `pnpm typecheck`
Expected: PASS，无类型错误。

- [ ] **Step 5: 提交**

```bash
git add packages/eval/src/art.ts packages/eval/test/art.test.ts packages/eval/src/index.ts packages/eval/src/cli.ts
git ls-files --eol packages/eval/src/art.ts packages/eval/test/art.test.ts packages/eval/src/cli.ts   # i/lf
git commit -m "feat(eval): blind-review votes format and Bradley-Terry art scores per criterion with bootstrap intervals and per-model means"
```

---

### Task 3: 盲评页的纯函数

**Files:**
- Create: `apps/arena/src/blind-model.ts`、`apps/arena/test/blind-model.test.ts`

**Interfaces:**
- Consumes: `Vote`（Task 2）——前端只从 `@arena/eval` 导入**类型**：它的入口会拉进 `publish.ts`、`blind.ts` 等用到 `node:fs`/`node:crypto` 的模块，不能在浏览器里运行时导入。投票文件的校验在 `blind-model.ts` 里本地手写（`parseVotesFile`），口径与 Task 2 的 `parseVotes` 相同。
- Produces（Task 4 依赖）：
  ```ts
  allPairs(ids: string[]): [string, string][]
  pairCount(votes: Vote[], x: string, y: string): number
  nextPair(ids: string[], votes: Vote[], rand?: () => number): { a: string; b: string } | null
  progress(ids: string[], votes: Vote[]): { pairs: number; total: number; votes: number }
  loadVotes(store: Pick<Storage, 'getItem'>, campaign: string): Vote[]
  saveVotes(store: Pick<Storage, 'setItem'>, campaign: string, votes: Vote[]): void
  exportVotes(campaign: string, votes: Vote[]): string
  importVotes(campaign: string, text: string, current: Vote[]): Vote[]
  parseVotesFile(raw: unknown): VotesFile
  ```

- [ ] **Step 1: 写失败的测试** `apps/arena/test/blind-model.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import type { Vote } from '@arena/eval';
import { allPairs, exportVotes, importVotes, loadVotes, nextPair, pairCount, progress, saveVotes } from '../src/blind-model';

const v = (a: string, b: string, at = '2026-11-29T00:00:00Z'): Vote => ({ a, b, looks: 'a', read: 'tie', at });
const ids = ['p', 'q', 'r'];

describe('选对', () => {
  it('allPairs：无序、不重复', () => {
    expect(allPairs(ids)).toEqual([['p', 'q'], ['p', 'r'], ['q', 'r']]);
  });
  it('pairCount：不分左右', () => {
    expect(pairCount([v('p', 'q'), v('q', 'p')], 'p', 'q')).toBe(2);
  });
  it('nextPair：总挑被比较次数最少的一对；左右由随机数决定', () => {
    const votes = [v('p', 'q'), v('p', 'r')];
    const n = nextPair(ids, votes, () => 0)!;
    expect([n.a, n.b].sort()).toEqual(['q', 'r']);
    const flipped = nextPair(ids, votes, () => 0.99)!;
    expect([flipped.a, flipped.b].sort()).toEqual(['q', 'r']);
    expect(flipped.a).not.toBe(n.a);
  });
  it('nextPair：少于两件作品返回 null', () => {
    expect(nextPair(['p'], [])).toBeNull();
  });
  it('progress：比较过的对数、总对数、票数', () => {
    expect(progress(ids, [v('p', 'q'), v('q', 'p')])).toEqual({ pairs: 1, total: 3, votes: 2 });
  });
});

describe('存取与导入导出', () => {
  const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, x: string) => void m.set(k, x), m }; };
  it('按战役分开存；读不到或坏数据时返回空', () => {
    const s = mem();
    saveVotes(s, 'c1', [v('p', 'q')]);
    expect(loadVotes(s, 'c1')).toHaveLength(1);
    expect(loadVotes(s, 'c2')).toEqual([]);
    s.setItem('arena-blind-c3', '{bad');
    expect(loadVotes(s, 'c3')).toEqual([]);
  });
  it('导出再导入：合并且去重（同一对、同一时刻的票只算一次）', () => {
    const text = exportVotes('c1', [v('p', 'q', 't1'), v('q', 'r', 't2')]);
    expect(JSON.parse(text)).toMatchObject({ version: 1, campaign: 'c1' });
    const merged = importVotes('c1', text, [v('p', 'q', 't1')]);
    expect(merged).toHaveLength(2);
    expect(importVotes('c1', text, merged)).toHaveLength(2);
  });
  it('导入别的战役或坏文件：报错，不改现有投票', () => {
    const cur = [v('p', 'q')];
    expect(() => importVotes('c1', exportVotes('c2', []), cur)).toThrow(/属于战役 c2/);
    expect(() => importVotes('c1', '{bad', cur)).toThrow(/不是合法的 JSON/);
    expect(() => importVotes('c1', '{"version":1,"campaign":"c1","votes":[{"a":"p"}]}', cur)).toThrow(/格式不对/);
    expect(cur).toHaveLength(1);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run apps/arena/test/blind-model.test.ts`
Expected: FAIL —— 找不到 `../src/blind-model`。

- [ ] **Step 3: 实现** `apps/arena/src/blind-model.ts`

```ts
import type { Vote, VotesFile } from '@arena/eval';

const CHOICES = ['a', 'b', 'tie'];
const isVote = (x: unknown): x is Vote => {
  const v = x as Record<string, unknown>;
  return !!v && typeof v === 'object' && Object.keys(v).length === 5
    && typeof v.a === 'string' && !!v.a && typeof v.b === 'string' && !!v.b
    && CHOICES.includes(v.looks as string) && CHOICES.includes(v.read as string) && typeof v.at === 'string';
};
/** 投票文件校验：与 eval 包里的 parseVotes 同口径（前端不能运行时导入 @arena/eval） */
export function parseVotesFile(raw: unknown): VotesFile {
  const f = raw as Record<string, unknown>;
  if (!f || typeof f !== 'object' || f.version !== 1 || typeof f.campaign !== 'string' || !f.campaign || !Array.isArray(f.votes) || !f.votes.every(isVote)) {
    throw new Error('投票文件格式不对：需要 { version: 1, campaign, votes: [{ a, b, looks, read, at }] }，looks / read 只能是 a、b、tie');
  }
  return f as unknown as VotesFile;
}

export function allPairs(ids: string[]): [string, string][] {
  const s = [...ids].sort();
  const out: [string, string][] = [];
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) out.push([s[i]!, s[j]!]);
  return out;
}

export const pairCount = (votes: Vote[], x: string, y: string) =>
  votes.filter(v => (v.a === x && v.b === y) || (v.a === y && v.b === x)).length;

/** 下一对：被比较次数最少的一对里随机挑一对，左右也随机 */
export function nextPair(ids: string[], votes: Vote[], rand: () => number = Math.random): { a: string; b: string } | null {
  const pairs = allPairs(ids);
  if (!pairs.length) return null;
  const counts = pairs.map(([x, y]) => pairCount(votes, x, y));
  const min = Math.min(...counts);
  const pool = pairs.filter((_, i) => counts[i] === min);
  const [x, y] = pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))]!;
  return rand() < 0.5 ? { a: x, b: y } : { a: y, b: x };
}

export function progress(ids: string[], votes: Vote[]): { pairs: number; total: number; votes: number } {
  const pairs = allPairs(ids);
  return { pairs: pairs.filter(([x, y]) => pairCount(votes, x, y) > 0).length, total: pairs.length, votes: votes.length };
}

const KEY = (campaign: string) => `arena-blind-${campaign}`;

export function loadVotes(store: Pick<Storage, 'getItem'>, campaign: string): Vote[] {
  const raw = store.getItem(KEY(campaign));
  if (!raw) return [];
  try {
    return parseVotesFile({ version: 1, campaign, votes: JSON.parse(raw) }).votes;
  } catch {
    return [];
  }
}

export function saveVotes(store: Pick<Storage, 'setItem'>, campaign: string, votes: Vote[]): void {
  store.setItem(KEY(campaign), JSON.stringify(votes));
}

export const exportVotes = (campaign: string, votes: Vote[]) => JSON.stringify({ version: 1, campaign, votes }, null, 2) + '\n';

/** 导入投票文件并与现有投票合并（同一对、同一时刻的票去重）；出错时抛错，不改现有投票 */
export function importVotes(campaign: string, text: string, current: Vote[]): Vote[] {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('导入的文件不是合法的 JSON'); }
  const file = parseVotesFile(raw);
  if (file.campaign !== campaign) throw new Error(`这个投票文件属于战役 ${file.campaign}，当前是 ${campaign}`);
  const key = (v: Vote) => `${v.a}|${v.b}|${v.at}`;
  const seen = new Set(current.map(key));
  return [...current, ...file.votes.filter(v => !seen.has(key(v)) && (seen.add(key(v)), true))];
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run apps/arena/test/blind-model.test.ts` 和 `pnpm typecheck`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add apps/arena/src/blind-model.ts apps/arena/test/blind-model.test.ts
git commit -m "feat(arena): blind review helpers — least-compared pair selection, progress, per-campaign vote storage, export and merge-import"
```

---

### Task 4: 盲评页

**Files:**
- Create: `apps/arena/src/blind-ui.ts`
- Modify: `apps/arena/src/load.ts`（加 `blindIndex`）、`apps/arena/src/main.ts`、`apps/arena/index.html`、`apps/arena/src/style.css`

**Interfaces:**
- Consumes: Task 3 全部；`createStage`、`FighterView`、`loadFighterAsset`（`@arena/render`）；`loadFighter`、`fighterBase`（`load.ts`）。
- Produces: `startBlind(q: URLSearchParams): Promise<void>`；`blindIndex(name: string): Promise<FighterEntry[]>`。

- [ ] **Step 1: `load.ts` 加 `blindIndex`**

在 `campaignIndex` 之后加：

```ts
/** 盲评集（pnpm eval blind 生成）：条目 id 是别名 */
export async function blindIndex(name: string): Promise<FighterEntry[]> {
  const raw = await text(`/campaigns/${encodeURIComponent(name)}/blind/index.json`).catch(() => { throw new Error(`战役 "${name}" 还没有盲评集。请先运行：pnpm eval blind eval/campaigns/${name}.json`); });
  return JSON.parse(raw) as FighterEntry[];
}
```

- [ ] **Step 2: `index.html` 加面板**

在 `<main id="board" hidden></main>` 之后加：

```html
  <div id="blind" hidden>
    <div id="blind-labels"><span>A</span><span>B</span></div>
    <div id="blind-panel">
      <div class="row">
        <button data-view="looks" class="cur">外形（转台）</button>
        <button data-view="move">招式</button>
        <select id="blind-move"></select>
        <span id="blind-missing"></span>
      </div>
      <div class="row q" data-q="looks"><b>外形更好看？</b><button data-v="a">A</button><button data-v="tie">差不多</button><button data-v="b">B</button></div>
      <div class="row q" data-q="read"><b>招式更好读？</b><button data-v="a">A</button><button data-v="tie">差不多</button><button data-v="b">B</button></div>
      <div class="row">
        <button id="blind-submit" disabled>提交，下一对（Enter）</button>
        <button id="blind-skip">跳过</button>
        <span id="blind-progress"></span>
        <button id="blind-export">导出投票</button>
        <label class="file">导入<input id="blind-import" type="file" accept=".json" hidden></label>
      </div>
    </div>
  </div>
```

- [ ] **Step 3: 实现 `apps/arena/src/blind-ui.ts`**

```ts
import { Engine, Scene, Vector3 } from '@babylonjs/core';
import type { Vote } from '@arena/eval';
import { createStage, FighterView, loadFighterAsset } from '@arena/render';
import { ALL_SLOTS } from '@arena/spec';
import { exportVotes, importVotes, loadVotes, nextPair, progress, saveVotes } from './blind-model';
import { blindIndex, loadFighter, type FighterEntry } from './load';

type Choice = Vote['looks'];
const $ = (id: string) => document.getElementById(id)!;

export async function startBlind(q: URLSearchParams): Promise<void> {
  const name = q.get('campaign');
  if (!name) throw new Error('盲评页需要 campaign 参数');
  document.body.dataset.mode = 'blind';
  $('hud').hidden = true;
  $('help').hidden = true;
  $('blind').hidden = false;
  const index = await blindIndex(name);
  const ids = index.map(e => e.id);
  let votes = loadVotes(localStorage, name);

  const canvas = $('view') as HTMLCanvasElement;
  const engine = new Engine(canvas, true, { stencil: true });
  addEventListener('resize', () => engine.resize());
  let scene: Scene | null = null;
  let views: [FighterView, FighterView] | null = null;
  let pair: { a: string; b: string } | null = null;
  let mode: 'looks' | 'move' = 'looks';
  let frame = 0;
  let angle = 0;
  const answer: { looks: Choice | null; read: Choice | null } = { looks: null, read: null };

  const entry = (id: string): FighterEntry => index.find(e => e.id === id)!;
  const refreshProgress = () => {
    const p = progress(ids, votes);
    $('blind-progress').textContent = `已比较 ${p.pairs} / ${p.total} 对，共 ${p.votes} 票`;
  };
  const refreshButtons = () => {
    for (const row of document.querySelectorAll<HTMLElement>('#blind .q')) {
      const k = row.dataset.q as 'looks' | 'read';
      for (const b of row.querySelectorAll<HTMLButtonElement>('button')) b.classList.toggle('cur', b.dataset.v === answer[k]);
    }
    ($('blind-submit') as HTMLButtonElement).disabled = !(answer.looks && answer.read);
  };

  /** 两边各自当前要显示的动画：外形 = 待机；招式 = 选中的槽（没有就待机并提示） */
  const pose = () => {
    if (!views) return;
    const slot = ($('blind-move') as HTMLSelectElement).value;
    const missing: string[] = [];
    views.forEach((fv, i) => {
      if (mode === 'move' && fv.lengths[`move_${slot}`]) {
        fv.show({ group: `move_${slot}`, frame: frame % fv.lengths[`move_${slot}`]! });
      } else {
        if (mode === 'move') missing.push(i === 0 ? 'A' : 'B');
        fv.show({ group: 'idle', frame: 0 });
      }
    });
    $('blind-missing').textContent = missing.length ? `${missing.join('、')} 没有这个招式（显示待机）` : '';
  };

  const layout = () => {
    if (!views) return;
    views[0].place(-900, 0, 1);
    views[1].place(900, 0, 1);
    for (const fv of views) fv.root.rotation.y = mode === 'looks' ? angle : 0;
  };

  async function show(p: { a: string; b: string }): Promise<void> {
    pair = p;
    answer.looks = null;
    answer.read = null;
    refreshButtons();
    const [fa, fb] = await Promise.all([loadFighter(entry(p.a)), loadFighter(entry(p.b))]);
    scene?.dispose();
    scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const { camera, shadow } = createStage(scene, { shadows: true });
    camera.position.set(0, 1.3, 5.2);
    camera.setTarget(new Vector3(0, 1.0, 0));
    const [aa, ab] = await Promise.all([loadFighterAsset(scene, fa.glbUrl), loadFighterAsset(scene, fb.glbUrl)]);
    views = [new FighterView(scene, aa, 'a_'), new FighterView(scene, ab, 'b_')];
    if (shadow) for (const fv of views) for (const m of fv.root.getChildMeshes()) shadow.addShadowCaster(m);
    const slots = ALL_SLOTS.filter(s => fa.def.moves[s] || fb.def.moves[s]);
    const sel = $('blind-move') as HTMLSelectElement;
    const keep = sel.value;
    sel.innerHTML = slots.map(s => `<option value="${s}">${s}</option>`).join('');
    if (slots.includes(keep as never)) sel.value = keep;
    frame = 0;
    layout();
    pose();
  }

  const next = async () => {
    const p = nextPair(ids, votes);
    if (!p) throw new Error('盲评集里少于两件作品，无法比较');
    await show(p);
  };

  for (const b of document.querySelectorAll<HTMLButtonElement>('#blind [data-view]')) {
    b.addEventListener('click', () => {
      mode = b.dataset.view as 'looks' | 'move';
      for (const x of document.querySelectorAll('#blind [data-view]')) x.classList.toggle('cur', x === b);
      frame = 0;
      layout();
      pose();
    });
  }
  $('blind-move').addEventListener('change', () => { frame = 0; pose(); });
  for (const row of document.querySelectorAll<HTMLElement>('#blind .q')) {
    for (const b of row.querySelectorAll<HTMLButtonElement>('button')) {
      b.addEventListener('click', () => { answer[row.dataset.q as 'looks' | 'read'] = b.dataset.v as Choice; refreshButtons(); });
    }
  }
  const submit = async () => {
    if (!pair || !answer.looks || !answer.read) return;
    votes = [...votes, { a: pair.a, b: pair.b, looks: answer.looks, read: answer.read, at: new Date().toISOString() }];
    saveVotes(localStorage, name, votes);
    refreshProgress();
    await next();
  };
  $('blind-submit').addEventListener('click', () => void submit());
  $('blind-skip').addEventListener('click', () => void next());
  addEventListener('keydown', e => { if (e.key === 'Enter') void submit(); });
  $('blind-export').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([exportVotes(name, votes)], { type: 'application/json' }));
    a.download = `${name}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('blind-import').addEventListener('change', async e => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      votes = importVotes(name, await f.text(), votes);
      saveVotes(localStorage, name, votes);
      refreshProgress();
    } catch (err) {
      alert((err as Error).message);
    }
  });

  let last = performance.now();
  let acc = 0;
  engine.runRenderLoop(() => {
    const now = performance.now();
    const dt = (now - last) / 1000;
    last = now;
    if (mode === 'looks') { angle += dt * 0.6; layout(); }
    else { acc += dt * 30; while (acc >= 1) { frame++; acc -= 1; } pose(); }
    scene?.render();
  });

  refreshProgress();
  await next();
}
```

说明：
- 招式视图以 30 帧/秒播放（模拟是 60 帧/秒，即半速慢放），两边同帧号同步。
- 两件作品都朝右（侧视），左右位置固定为 A 左、B 右；谁在左由 `nextPair` 随机决定。
- 页面上只出现"A""B"和别名所在的 URL 路径；不读取任何名字。

- [ ] **Step 4: 接到 `main.ts` 与样式**

`apps/arena/src/main.ts`：
- 导入 `import { startBlind } from './blind-ui';`
- `if (mode === 'work') return startWork(q);` 之后加 `if (mode === 'blind') return startBlind(q);`
- 未知模式的报错文字加上 `blind`。

`apps/arena/src/style.css` 末尾加：

```css
#blind-labels { position: fixed; top: 18%; left: 0; right: 0; display: flex; justify-content: space-around; font: bold 42px/1 system-ui, sans-serif; color: rgba(255, 255, 255, .75); pointer-events: none; }
#blind-panel { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); width: min(760px, 96vw); padding: 10px 14px; background: rgba(0, 0, 0, .7); border-radius: 8px; font-size: 14px; }
#blind-panel .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 4px 0; }
#blind-panel .q b { width: 9em; }
#blind-panel button { background: #2a2a2a; color: #ddd; border: 1px solid #555; border-radius: 4px; padding: 3px 10px; cursor: pointer; }
#blind-panel button.cur { background: #3d5a80; border-color: #8ab; color: #fff; }
#blind-panel button:disabled { opacity: .45; cursor: default; }
#blind-panel .file { cursor: pointer; color: #9cf; }
#blind-missing { color: #f3d98b; }
```

- [ ] **Step 5: 类型检查与单测回归**

Run: `pnpm typecheck` 和 `pnpm exec vitest run apps/arena`
Expected: 无错误，全部通过。（页面行为在 Task 6 用浏览器检查。）

- [ ] **Step 6: 提交**

```bash
git add apps/arena/src/blind-ui.ts apps/arena/src/load.ts apps/arena/src/main.ts apps/arena/index.html apps/arena/src/style.css
git ls-files --eol apps/arena/src/blind-ui.ts apps/arena/index.html apps/arena/src/style.css   # i/lf
git commit -m "feat(arena): blind review page — two anonymous works side by side on a shared turntable or in sync on one move, two questions, local vote storage with export/import"
```

---

### Task 5: 排名页的"美术盲评"一节

**Files:**
- Modify: `apps/arena/src/load.ts`（加 `loadArt`）、`apps/arena/src/board-ui.ts`、`apps/arena/src/board-model.ts`
- Test: `apps/arena/test/board-model.test.ts`

**Interfaces:**
- Consumes: `ArtResult`、`ArtCriterion`（Task 2，类型）。
- Produces: `loadArt(name: string): Promise<ArtResult | null>`；`artLabel(rating: number, ci: [number, number] | null): string`（`board-model.ts`）。

- [ ] **Step 1: 写失败的测试**

`apps/arena/test/board-model.test.ts`：导入里加 `artLabel`，并在文件末尾加：

```ts
describe('artLabel', () => {
  it('评分取整，附区间；没被比较时写"未被比较"', () => {
    expect(artLabel(1043.6, [990.2, 1101.9])).toBe('1044（990–1102）');
    expect(artLabel(1000, null)).toBe('1000（未被比较）');
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run apps/arena/test/board-model.test.ts`
Expected: FAIL —— `artLabel` 不存在。

- [ ] **Step 3: 实现**

`apps/arena/src/board-model.ts` 末尾加：

```ts
export const artLabel = (rating: number, ci: [number, number] | null) =>
  `${Math.round(rating)}（${ci ? `${Math.round(ci[0])}–${Math.round(ci[1])}` : '未被比较'}）`;
```

`apps/arena/src/load.ts`：类型导入加 `ArtResult`；在 `loadBoard` 之后加：

```ts
/** 美术盲评结果（pnpm eval art 生成）；还没有时返回 null */
export async function loadArt(name: string): Promise<ArtResult | null> {
  const r = await fetch(`/campaigns/${encodeURIComponent(name)}/art.json`);
  if (!r.ok) return null;
  try {
    const a = JSON.parse(await r.text()) as ArtResult;
    return a.version === 1 ? a : null;
  } catch {
    return null;
  }
}
```

（开发服务器对不存在的路径可能回 `index.html`，所以解析失败也当"没有"。）

`apps/arena/src/board-ui.ts`：
- 类型导入加 `ArtResult`；从 `./board-model` 多导入 `artLabel`；从 `./load` 多导入 `loadArt`。
- 在 `provenance` 函数之后加：
  ```ts
  function artSection(art: ArtResult | null, name: string): string {
    if (!art) return `<p class="note">还没有盲评结果。生成盲评集：<code>pnpm eval blind eval/campaigns/${esc(name)}.json</code>，在 <a href="?${new URLSearchParams({ mode: 'blind', campaign: name })}">盲评页</a> 评完、导出到 <code>eval/art/${esc(name)}.json</code>，再运行 <code>pnpm eval art eval/campaigns/${esc(name)}.json</code>。</p>`;
    const table = (title: string, c: ArtResult['criteria']['looks']) => `<h3>${title}</h3>
      <table><tr><th>作品</th><th>参赛配置</th><th>评分（95% 区间）</th><th>胜 / 负 / 平</th></tr>${c.works.map(w => `<tr><td>${esc(w.name)}</td><td>${w.contestant ? esc(w.contestant) : '锚点'}</td><td>${artLabel(w.rating, w.ci)}</td><td>${w.wins} / ${w.losses} / ${w.ties}</td></tr>`).join('')}</table>
      <table><tr><th>参赛配置</th><th>作品数</th><th>平均评分（95% 区间）</th></tr>${c.models.map(m => `<tr><td>${esc(m.contestant)}</td><td>${m.works}</td><td>${artLabel(m.mean, m.ci)}</td></tr>`).join('')}</table>`;
    return `<p class="note">单人盲评，${art.votes} 票，基于 v${art.boardVersion} 的作品；不计入主分。评分 1000 = 虚拟平均对手，高 400 分约等于 10 倍的"被选中"强度。${art.excluded.length ? `不参加：${art.excluded.map(e => `${esc(e.key)}（${esc(e.reason)}）`).join('、')}。` : ''}<a href="?${new URLSearchParams({ mode: 'blind', campaign: name })}">继续盲评</a></p>
      ${table('外形更好看', art.criteria.looks)}${table('招式更好读', art.criteria.read)}`;
  }
  ```
- `startBoard` 里，`const board = await loadBoard(ref);` 改为：
  ```ts
  const [board, art] = await Promise.all([loadBoard(ref), loadArt(ref.name)]);
  ```
  `root.innerHTML` 的模板里，在 `<h2>分项分</h2>${subTable(board)}` 之后、`<h2>溯源</h2>` 之前加 `<h2>美术盲评</h2>${artSection(art, ref.name)}`。

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run apps/arena` 和 `pnpm typecheck`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add apps/arena/src/board-model.ts apps/arena/src/load.ts apps/arena/src/board-ui.ts apps/arena/test/board-model.test.ts
git commit -m "feat(arena): leaderboard shows blind art scores (looks, readability) as a separate section, with a pointer to the blind page"
```

---

### Task 6: 生成 p2-first 盲评集、浏览器检查、文档

**Files:**
- Modify: `eval/README.md`、`apps/arena/README.md`、`docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§10 P3 段落、§11 第 4 条）
- 不提交任何投票文件

- [ ] **Step 1: 准备数据**

worktree 里没有 `runs/` 与已发布的版本。从主检出拷 `runs/campaigns/p2-first` 与 `apps/arena/public/campaigns/p2-first`（含 v1、v2），然后：

```bash
pnpm eval publish eval/campaigns/p2-first.json   # 预期：赛果没有变化，仍是 v2
pnpm eval blind eval/campaigns/p2-first.json
```

Expected: `盲评集：p2-first v2，N 件作品`。N = 11 减去 `defaultBody === true` 的作品数（p2-first 预期全部自制外形，N = 11）；如有排除，打印原因。

- [ ] **Step 2: 出分流程用临时投票验证**（不提交）

用 node 生成一个临时投票文件：对 `blind/index.json` 的前 4 个别名两两各一票（随便填 a/b/tie），写到系统临时目录；运行：

```bash
pnpm eval art eval/campaigns/p2-first.json --votes <临时文件>
```

Expected：打印两项评分表（被比较的 4 件有区间，其余 7 件"未被比较"），写出 `public/campaigns/p2-first/art.json`。再故意在临时文件里加一票不存在的别名，确认报"不认识的作品"。检查完**删除** `public/campaigns/p2-first/art.json` 与临时文件。

- [ ] **Step 3: 浏览器检查**

会话 `.claude/launch.json` 加 worktree 的预览配置（端口 5190，先确认主检出的服务没在跑），打开后逐项检查：

1. `?mode=blind&campaign=p2-first`：画面上左右两个角色、上方大字"A""B"；没有任何名字、作者、参赛配置。页面文本（`document.body.innerText`）与网络请求 URL 里不出现 `deepseek`、`grok`、`claude`、作品名（Review Focus 1）。
2. "外形"视图：两者同步转台旋转；"招式"视图：选 `5L`，两者从侧面同步循环出招；换一个只有一方有的槽时，另一方站待机并显示"X 没有这个招式"（如果所有作品招式槽都齐全，用浏览器控制台临时删掉一方 `fv.lengths` 里的那项来验证提示逻辑，验证后刷新）。
3. 两个问题各点一个答案前"提交"不可用；点完后 Enter 提交，进入下一对，进度变为"已比较 1 / 55 对，共 1 票"；刷新页面后进度保留。
4. "导出投票"生成的 JSON 能被"导入"（重复导入票数不变）；导入一个 `campaign` 不同的文件弹出错误、票数不变。
5. 排名页 `?mode=board&campaign=p2-first` 的"美术盲评"一节：没有 `art.json` 时显示如何生成的说明与盲评页链接；用 Step 2 的临时投票生成一次 `art.json` 后刷新，显示两张评分表和模型平均；检查完删掉 `art.json`。
6. 控制台没有报错。
7. **检查完清空预览浏览器里的测试投票**：在控制台执行 `localStorage.removeItem('arena-blind-p2-first')`，确认盲评页进度回到"已比较 0 / 55 对"。

- [ ] **Step 4: 文档**

`eval/README.md` 末尾加：

```markdown
## 美术盲评

1. `pnpm eval blind <配置文件>`：从战役最新发布的版本生成盲评集 `campaigns/<名>/blind/`。作品用由作品哈希派生的别名，只带渲染文件（不带名字、作者、设计说明、AI）；用了默认人偶的作品不参加（spec D9）。
2. 打开 `?mode=blind&campaign=<名>` 两两比较"外形更好看""招式更好读"。投票存在浏览器里，评完点"导出投票"，把文件放到 `eval/art/<名>.json` 并提交（它是可复核的原始记录）。
3. `pnpm eval art <配置文件> [--votes <文件>]`：按 Bradley–Terry 出分（平局各半胜；1000 = 虚拟平均对手），自助法给 95% 区间，按模型取平均（锚点不计）。结果写到 `campaigns/<名>/art.json`，排名页"美术盲评"一节显示。盲评不计入主分。

盲评集换了作品（例如新版本多了作品）后，旧投票里不认识的别名会让 `pnpm eval art` 报错：旧票需要重新评。
```

`apps/arena/README.md`，在 `?mode=work` 那一行之后加：

```markdown
- `?mode=blind&campaign=p2-first`：美术盲评页（需先 `pnpm eval blind eval/campaigns/p2-first.json`）。左右两件匿名作品，"外形"视图同步转台，"招式"视图同步慢放同一个招式；回答两个问题后 Enter 提交。投票存在浏览器里，可导出 / 导入。
```

spec §10 P3 段落末尾加：`P3c（2026-11-29）：人工单人盲评（盲评集、盲评页、Bradley–Terry 出分），见 docs/plans/2026-11-29-p3c-blind-review.md。`

spec §11 第 4 条改为：

```markdown
4. ~~美术评审方式~~（2026-11-29 已定）：先做**人工盲评、单人评审**（P3c）；VLM 评审以后单独一步，需要付费，届时再确认。
```

- [ ] **Step 5: 全量测试与提交**

Run: `pnpm typecheck` 和 `pnpm test`
Expected: 全部通过。

```bash
git add eval/README.md apps/arena/README.md docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md
git status --short   # 确认没有 runs/、apps/arena/public/、eval/art/、docs/project-memory/ 下的文件
git ls-files --eol eval/README.md apps/arena/README.md docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md   # i/lf
git commit -m "docs: blind art review workflow; open question 4 decided (single-rater human review first)"
```

- [ ] **Step 6: 清理**

删掉 launch 配置、停掉预览。合并到 main 之后（需用户确认），在主检出运行 `pnpm eval blind eval/campaigns/p2-first.json`，然后由用户自己评、导出、提交 `eval/art/p2-first.json`、运行 `pnpm eval art`。
