# 对战台网页导航整理 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给对战台网页加一条顶部导航（角色 · 对战 · 赛事 · 回放），新增角色首页、角色页、统一的对战页；所有角色（本地 + 战役作品）都能看资料、能用玩家或 AI 控制开打。

**Architecture:** 纯函数（网址 ↔ 状态、路由表、导航 HTML、卡片 HTML、角色页动作列表）放在 `*-model.ts` / `routes.ts`，用 vitest 测；界面模块只拼 DOM、调用纯函数。角色列表加载从 `duel-ui.ts` 抽到 `roster-load.ts` 共用。实时对局 `startPlay` 改成接收两个已解析的 `FighterEntry` 和每边控制方式，所以战役角色也能被玩家操作。有玩家一方时整页跳到带 `live=1` 的对战网址（`startPlay` 挂全局键盘监听，整页加载最干净）；两边都是 AI 时沿用对战台"无界面跑完 → 回放"。

**Tech Stack:** TypeScript、Vite 7、Babylon.js 8.56、Vitest；pnpm monorepo（`apps/arena`、`packages/render` 等）。

**Spec:** `docs/specs/2026-12-04-arena-navigation-design.md`

## Global Constraints

- 只改 `apps/arena`（网页端）；不改模拟器、角色包、评测流程，不动 `packages/`（不需要重建镜像）。
- 角色键沿用 `duel-roster`：本地角色是 id，战役作品是 `<战役>:<条目 id>`；全站只用这一套键。
- 旧网址 `mode=local|cpu|watch|duel|preview|work|blind|replay|board` 全部保留、行为不变；只有不带 mode 的根地址从本地双人改成角色首页。`mode=duel` 改为进入对战页（行为等价：两边 AI → 生成回放）。
- `mode=preview` 页面不显示导航（截图工具依赖它）。
- 导航文字固定为：`Agent 格斗台`，`角色 · 对战 · 赛事 · 回放`。
- 控制方式文字：`玩家（键盘）` / `自带 AI` / `通用 AI · 均衡` / `通用 AI · 压制` / `通用 AI · 远程` / `通用 AI · 反击`。
- 键位说明一行（与 `packages/render/src/keyboard.ts` 的 `P1_KEYS` / `P2_KEYS` 一致）：`P1：WASD 移动，J 轻 · K 重 · L 必杀 · U 防御 ｜ P2：方向键移动，小键盘 1 轻 · 2 重 · 3 必杀 · 0 防御（或 , . / M） ｜ 对局中 Esc 返回选人`。
- 网址参数：`p1`、`p2`、`p1ctl`、`p2ctl`、`seed`，实时对局再加 `live=1`；`hidenav=1` 完全隐藏导航。
- 文件一律 LF 换行（用编辑工具写；如用 Python 写文件须 `newline=''`）。
- 不做：缩略图、搜索 / 筛选、网页上启动报名或循环赛、改排名页 / 盲评页内容（只加导航）。
- 提交署名行：`Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。
- 测试命令（仓库根 `E:/fightinggame-nav`）：`pnpm vitest run apps/arena/test/<文件>`；全套 `pnpm test`；类型检查 `pnpm typecheck`。

## Review Focus

1. **角色键里有冒号 / 中文**（`s1-champion:deepseek-…`）：放进网址要 `URLSearchParams` 编码，刷新后能原样解析回来、下拉框能选中。→ Task 1 测往返。
2. **网址里的角色键不存在**（旧链接、战役被删）：对战页退回默认角色而不是空白；角色页显示"没有这个角色"并给回首页的链接，不抛未捕获异常。→ Task 1 测 `pickKey`；Task 6 测 `characterHeader` 找不到时返回 null。
3. **只有 P2 是玩家**（P1 AI、P2 键盘）：P2 用 P2 键位，P1 用所选大脑。→ Task 1 测 `humanSides`；Task 3 的 `startPlay` 按 `human[i]` 选键位。
4. **角色没有某些招式槽 / 没有 DESIGN.md / 没有使用统计和成本（本地角色）**：动作下拉只列存在的槽；招式表只出帧数据；设计说明写"没有提交设计说明"；DESIGN.md / frames.json 读取失败不让整页报错。→ Task 6 测 `actionOptions`、`moveRows(def, null, null)`。
5. **旧 `?mode=duel&p1brain=generic:zoner` 链接**：进对战页后 P1 控制是"通用 AI · 远程"，且默认两边 AI（不是玩家）。→ Task 1 测 `parseFight` 的旧参数映射。

---

## 文件结构

| 文件 | 职责 | 新 / 改 |
|---|---|---|
| `apps/arena/src/fight-model.ts` | 控制方式常量、`FightState` ↔ 网址、`humanSides` / `isLive`、`legacyHuman`、`pickKey` | 新 |
| `apps/arena/src/routes.ts` | `routeOf(q)` 路由表、`NAV` 导航项、`navCurrent`、`navHtml`（纯） | 新 |
| `apps/arena/src/nav.ts` | `mountNav(route, q, opts)`：写入 `#nav`，处理收起 / 隐藏 | 新 |
| `apps/arena/src/roster-load.ts` | `loadRoster()`、`manifestMeta()`（从 `duel-ui.ts` 搬来） | 新 |
| `apps/arena/src/duel-roster.ts` | `RosterItem` 加 `campaign: CampaignRef \| null` | 改 |
| `apps/arena/src/roster-model.ts` | `rosterCardsHtml(groups)`、`characterHref(key)`（纯） | 新 |
| `apps/arena/src/roster-ui.ts` | 角色首页 | 新 |
| `apps/arena/src/character-model.ts` | `actionOptions`、`characterHeader`、`fightHref`（纯） | 新 |
| `apps/arena/src/character-ui.ts` | 角色页（3D 展示 + 资料） | 新 |
| `apps/arena/src/move-table.ts` | `moveTable(rows, hasUsage, opts)`（从 `work-ui.ts` 搬来，加可点行） | 新 |
| `apps/arena/src/play.ts` | `startPlay(opts: PlayOpts)`；`startLegacyPlay(mode, q, index)` | 改 |
| `apps/arena/src/fight-ui.ts` | 对战页（`git mv duel-ui.ts fight-ui.ts` 后改） | 改名 + 改 |
| `apps/arena/src/main.ts` | 按 `routeOf` 分派；挂导航 | 改 |
| `apps/arena/index.html` | 加 `#nav`、`#roster`、`#character` 容器 | 改 |
| `apps/arena/src/style.css` | 导航、卡片、角色页、对战页样式 | 改 |
| `apps/arena/test/fight-model.test.ts`、`routes.test.ts`、`roster-model.test.ts`、`character-model.test.ts` | 纯函数单测 | 新 |
| `apps/arena/test/duel-roster.test.ts` | 断言 `campaign` 字段 | 改 |

---

### Task 1: fight-model（对战选择状态 ↔ 网址）

**Files:**
- Create: `apps/arena/src/fight-model.ts`
- Test: `apps/arena/test/fight-model.test.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  - `export const CTLS: readonly string[]`（`['human','self','generic:balanced','generic:pressure','generic:zoner','generic:counter']`）
  - `export const CTL_LABEL: Record<string, string>`
  - `export interface FightState { p1: string; p2: string; p1ctl: string; p2ctl: string; seed: string }`
  - `export function parseFight(q: URLSearchParams): FightState`
  - `export function fightUrl(s: FightState, live?: boolean): string`（以 `?` 开头）
  - `export function humanSides(s: FightState): [boolean, boolean]`
  - `export function isLive(s: FightState): boolean`
  - `export function legacyHuman(mode: 'local' | 'cpu' | 'watch'): [boolean, boolean]`
  - `export function pickKey(v: string | null | undefined, keys: Set<string>, fallback: string): string`

- [ ] **Step 1: 写失败的测试**

```ts
// apps/arena/test/fight-model.test.ts
import { describe, it, expect } from 'vitest';
import { CTL_LABEL, CTLS, fightUrl, humanSides, isLive, legacyHuman, parseFight, pickKey, type FightState } from '../src/fight-model';

const q = (s: string) => new URLSearchParams(s);
const base: FightState = { p1: 's1-champion:deepseek-a1', p2: 'iron-tide', p1ctl: 'human', p2ctl: 'self', seed: '' };

describe('fight-model', () => {
  it('每种控制方式都有中文名', () => {
    expect(CTLS.map(c => CTL_LABEL[c])).toEqual(['玩家（键盘）', '自带 AI', '通用 AI · 均衡', '通用 AI · 压制', '通用 AI · 远程', '通用 AI · 反击']);
  });

  it('缺省：P1 玩家、P2 自带 AI、种子空', () => {
    expect(parseFight(q('mode=fight'))).toEqual({ p1: '', p2: '', p1ctl: 'human', p2ctl: 'self', seed: '' });
  });

  it('网址往返：带冒号的角色键原样回来', () => {
    const s = { ...base, p2ctl: 'generic:zoner', seed: '42' };
    const url = fightUrl(s);
    expect(url.startsWith('?mode=fight&')).toBe(true);
    expect(parseFight(q(url.slice(1)))).toEqual(s);
  });

  it('live 网址多一个 live=1；空种子不写进网址', () => {
    const url = fightUrl(base, true);
    expect(q(url.slice(1)).get('live')).toBe('1');
    expect(q(url.slice(1)).has('seed')).toBe(false);
  });

  it('未知控制方式退回缺省', () => {
    expect(parseFight(q('mode=fight&p1ctl=bogus&p2ctl=human'))).toMatchObject({ p1ctl: 'human', p2ctl: 'human' });
  });

  it('旧对战台网址：mode=duel 两边默认自带 AI，p1brain/p2brain 映射成控制方式', () => {
    expect(parseFight(q('mode=duel&p1=a&p2=b&p1brain=generic:zoner'))).toEqual({ p1: 'a', p2: 'b', p1ctl: 'generic:zoner', p2ctl: 'self', seed: '' });
  });

  it('只有 P2 是玩家时只有 P2 走键盘', () => {
    const s = { ...base, p1ctl: 'self', p2ctl: 'human' };
    expect(humanSides(s)).toEqual([false, true]);
    expect(isLive(s)).toBe(true);
    expect(isLive({ ...base, p1ctl: 'self' })).toBe(false);
  });

  it('旧 local / cpu / watch 对应的玩家方', () => {
    expect(legacyHuman('local')).toEqual([true, true]);
    expect(legacyHuman('cpu')).toEqual([true, false]);
    expect(legacyHuman('watch')).toEqual([false, false]);
  });

  it('pickKey：不存在的键退回缺省', () => {
    const keys = new Set(['a', 'c:b']);
    expect(pickKey('c:b', keys, 'a')).toBe('c:b');
    expect(pickKey('gone', keys, 'a')).toBe('a');
    expect(pickKey(null, keys, 'a')).toBe('a');
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run apps/arena/test/fight-model.test.ts`
Expected: FAIL，找不到模块 `../src/fight-model`

- [ ] **Step 3: 实现**

```ts
// apps/arena/src/fight-model.ts
/** 对战页的选择：两个角色键 + 每边控制方式 + 种子。纯函数，网址可分享、可刷新 */
export const CTLS = ['human', 'self', 'generic:balanced', 'generic:pressure', 'generic:zoner', 'generic:counter'] as const;
export const CTL_LABEL: Record<string, string> = {
  human: '玩家（键盘）', self: '自带 AI',
  'generic:balanced': '通用 AI · 均衡', 'generic:pressure': '通用 AI · 压制',
  'generic:zoner': '通用 AI · 远程', 'generic:counter': '通用 AI · 反击',
};

export interface FightState { p1: string; p2: string; p1ctl: string; p2ctl: string; seed: string }

const ctl = (v: string | null, fallback: string) => ((CTLS as readonly string[]).includes(v ?? '') ? v! : fallback);

/** 旧 mode=duel 网址：两边默认自带 AI，p1brain / p2brain 当作控制方式 */
export function parseFight(q: URLSearchParams): FightState {
  const legacy = q.get('mode') === 'duel';
  return {
    p1: q.get('p1') ?? '', p2: q.get('p2') ?? '',
    p1ctl: ctl(q.get('p1ctl') ?? q.get('p1brain'), legacy ? 'self' : 'human'),
    p2ctl: ctl(q.get('p2ctl') ?? q.get('p2brain'), 'self'),
    seed: q.get('seed') ?? '',
  };
}

export function fightUrl(s: FightState, live = false): string {
  const q = new URLSearchParams({ mode: 'fight' });
  if (s.p1) q.set('p1', s.p1);
  if (s.p2) q.set('p2', s.p2);
  q.set('p1ctl', s.p1ctl);
  q.set('p2ctl', s.p2ctl);
  if (s.seed.trim()) q.set('seed', s.seed.trim());
  if (live) q.set('live', '1');
  return `?${q.toString()}`;
}

export const humanSides = (s: FightState): [boolean, boolean] => [s.p1ctl === 'human', s.p2ctl === 'human'];
export const isLive = (s: FightState) => humanSides(s).some(Boolean);

export function legacyHuman(mode: 'local' | 'cpu' | 'watch'): [boolean, boolean] {
  return [mode !== 'watch', mode === 'local'];
}

export const pickKey = (v: string | null | undefined, keys: Set<string>, fallback: string) => (v && keys.has(v) ? v : fallback);
```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm vitest run apps/arena/test/fight-model.test.ts`
Expected: PASS（9 个）

- [ ] **Step 5: 提交**

```bash
git add apps/arena/src/fight-model.ts apps/arena/test/fight-model.test.ts
git commit -m "feat(arena): 对战页选择状态与网址（fight-model）"
```

---

### Task 2: 路由表与导航栏

**Files:**
- Create: `apps/arena/src/routes.ts`、`apps/arena/src/nav.ts`
- Modify: `apps/arena/index.html`（`<body>` 开头加 `<nav id="nav" hidden></nav>`）、`apps/arena/src/style.css`
- Test: `apps/arena/test/routes.test.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  - `export type Route = 'roster'|'character'|'fight'|'board'|'work'|'blind'|'replay'|'preview'|'local'|'cpu'|'watch'`
  - `export function routeOf(q: URLSearchParams): Route`（未知 mode 抛错，信息列出可用 mode）
  - `export const NAV: { route: Route; label: string; href: string }[]`
  - `export function navCurrent(r: Route): Route | null`
  - `export function navHtml(cur: Route | null): string`
  - `export function mountNav(route: Route, q: URLSearchParams, opts?: { collapsed?: boolean }): void`（在 `nav.ts`）

- [ ] **Step 1: 写失败的测试**

```ts
// apps/arena/test/routes.test.ts
import { describe, it, expect } from 'vitest';
import { navCurrent, navHtml, NAV, routeOf } from '../src/routes';

const q = (s: string) => new URLSearchParams(s);

describe('routeOf', () => {
  it('不带 mode → 角色首页', () => expect(routeOf(q(''))).toBe('roster'));
  it('新 mode', () => {
    for (const m of ['roster', 'character', 'fight'] as const) expect(routeOf(q(`mode=${m}`))).toBe(m);
  });
  it('旧 mode 都保留，duel 进对战页', () => {
    for (const m of ['board', 'work', 'blind', 'replay', 'preview', 'local', 'cpu', 'watch'] as const) expect(routeOf(q(`mode=${m}`))).toBe(m);
    expect(routeOf(q('mode=duel'))).toBe('fight');
  });
  it('未知 mode 报错并列出可用的', () => expect(() => routeOf(q('mode=xyz'))).toThrow(/未知模式 "xyz".*fight/));
});

describe('导航', () => {
  it('四项，顺序固定', () => expect(NAV.map(n => n.label)).toEqual(['角色', '对战', '赛事', '回放']));
  it('子页面高亮所属导航项', () => {
    expect(navCurrent('character')).toBe('roster');
    expect(navCurrent('work')).toBe('board');
    expect(navCurrent('blind')).toBe('board');
    expect(navCurrent('local')).toBe('fight');
    expect(navCurrent('preview')).toBeNull();
  });
  it('navHtml 标出当前项、带标题', () => {
    const h = navHtml('fight');
    expect(h).toContain('Agent 格斗台');
    expect(h).toMatch(/<a class="cur" href="\?mode=fight">对战<\/a>/);
    expect(h.match(/class="cur"/g)).toHaveLength(1);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run apps/arena/test/routes.test.ts`
Expected: FAIL，找不到模块 `../src/routes`

- [ ] **Step 3: 实现 `routes.ts`**

```ts
// apps/arena/src/routes.ts
export type Route = 'roster' | 'character' | 'fight' | 'board' | 'work' | 'blind' | 'replay' | 'preview' | 'local' | 'cpu' | 'watch';
const ROUTES: Route[] = ['roster', 'character', 'fight', 'board', 'work', 'blind', 'replay', 'preview', 'local', 'cpu', 'watch'];

/** 不带 mode 是角色首页；旧的 duel 网址进对战页；其余旧 mode 原样保留 */
export function routeOf(q: URLSearchParams): Route {
  const m = q.get('mode');
  if (!m) return 'roster';
  if (m === 'duel') return 'fight';
  if ((ROUTES as string[]).includes(m)) return m as Route;
  throw new Error(`未知模式 "${m}"：可用 ${[...ROUTES, 'duel'].join('、')}`);
}

export const NAV: { route: Route; label: string; href: string }[] = [
  { route: 'roster', label: '角色', href: '?mode=roster' },
  { route: 'fight', label: '对战', href: '?mode=fight' },
  { route: 'board', label: '赛事', href: '?mode=board' },
  { route: 'replay', label: '回放', href: '?mode=replay' },
];

const PARENT: Partial<Record<Route, Route>> = { character: 'roster', work: 'board', blind: 'board', local: 'fight', cpu: 'fight', watch: 'fight' };

export function navCurrent(r: Route): Route | null {
  if (NAV.some(n => n.route === r)) return r;
  return PARENT[r] ?? null;
}

export function navHtml(cur: Route | null): string {
  const items = NAV.map(n => `<a${n.route === cur ? ' class="cur"' : ''} href="${n.href}">${n.label}</a>`).join('<span class="dot">·</span>');
  return `<a class="brand" href="?mode=roster">Agent 格斗台</a><span class="items">${items}</span><button class="nav-toggle" type="button" title="展开导航">☰</button>`;
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm vitest run apps/arena/test/routes.test.ts`
Expected: PASS（7 个）

- [ ] **Step 5: 实现 `nav.ts`、HTML 容器和样式**

```ts
// apps/arena/src/nav.ts
import { navCurrent, navHtml, type Route } from './routes';

/**
 * 顶部导航。preview（截图用）和 hidenav=1 完全不显示；
 * collapsed（实时对局、旧 local/cpu/watch、回放播放中）只剩左上角 ☰，点开再展开。
 */
export function mountNav(route: Route, q: URLSearchParams, opts: { collapsed?: boolean } = {}): void {
  const nav = document.getElementById('nav')!;
  if (route === 'preview' || q.get('hidenav') === '1') { nav.hidden = true; return; }
  nav.innerHTML = navHtml(navCurrent(route));
  nav.hidden = false;
  document.body.dataset.nav = opts.collapsed ? 'collapsed' : 'open';
  nav.querySelector('.nav-toggle')!.addEventListener('click', () => {
    document.body.dataset.nav = document.body.dataset.nav === 'collapsed' ? 'open' : 'collapsed';
  });
}

/** 页面在运行中切换收起状态（对战页：开打收起，回到选人展开） */
export const setNavCollapsed = (c: boolean) => { if (document.body.dataset.nav) document.body.dataset.nav = c ? 'collapsed' : 'open'; };
```

`setNavCollapsed` 也写进本任务 Interfaces 的 Produces：`export const setNavCollapsed: (c: boolean) => void`。

`apps/arena/index.html`：在 `<body>` 后第一行加 `<nav id="nav" hidden></nav>`。

`apps/arena/src/style.css` 末尾追加：

```css
/* 顶部导航 */
#nav { position: fixed; top: 0; left: 0; right: 0; height: 40px; z-index: 50; display: flex; align-items: center; gap: 18px; padding: 0 16px; background: rgba(10, 12, 20, .92); border-bottom: 1px solid #345; font: 14px/1 "Microsoft YaHei", sans-serif; }
#nav a { color: #cde; text-decoration: none; }
#nav a.cur { color: #fff; font-weight: bold; border-bottom: 2px solid #6af; padding-bottom: 2px; }
#nav .brand { font-weight: bold; color: #fff; }
#nav .items { display: flex; gap: 8px; align-items: center; }
#nav .dot { opacity: .4; }
#nav .nav-toggle { display: none; background: none; border: 1px solid #456; color: #cde; cursor: pointer; padding: 2px 8px; }
body[data-nav="collapsed"] #nav { right: auto; height: auto; padding: 4px; background: rgba(10, 12, 20, .6); border: none; }
body[data-nav="collapsed"] #nav .brand, body[data-nav="collapsed"] #nav .items { display: none; }
body[data-nav="collapsed"] #nav .nav-toggle { display: block; }
body[data-nav="open"] #board, body[data-nav="open"] #roster, body[data-nav="open"] #character { padding-top: 56px; }
body[data-nav="open"] #duel { top: 56px; }
```

- [ ] **Step 6: 类型检查**

Run: `pnpm typecheck`
Expected: 无错误

- [ ] **Step 7: 提交**

```bash
git add apps/arena/src/routes.ts apps/arena/src/nav.ts apps/arena/test/routes.test.ts apps/arena/index.html apps/arena/src/style.css
git commit -m "feat(arena): 路由表与顶部导航栏"
```

---

### Task 3: roster-load 抽取 + RosterItem 带出处

**Files:**
- Create: `apps/arena/src/roster-load.ts`
- Modify: `apps/arena/src/duel-roster.ts`（`RosterItem`、`localItems`、`campaignItems`）、`apps/arena/src/duel-ui.ts`（删去 `manifestMeta` / `loadRoster`，改为 import）
- Test: `apps/arena/test/duel-roster.test.ts`

**Interfaces:**
- Consumes: `CampaignRef`（`./board-model`）
- Produces:
  - `RosterItem.campaign: CampaignRef | null`（本地角色 null；战役作品 `{ name, v }`）
  - `export async function loadRoster(): Promise<{ roster: RosterItem[]; warnings: string[] }>`（`roster-load.ts`）

- [ ] **Step 1: 写失败的测试**（加到 `apps/arena/test/duel-roster.test.ts` 末尾，复用文件里已有的 `entry`、`work` 工具函数）

```ts
describe('RosterItem.campaign（出处，角色页用来找排名和成本）', () => {
  it('战役作品带战役名和版本，本地角色是 null', () => {
    const [c] = campaignItems('s1-champion', 2, 'rules-0.5', [entry('ds-a1')], [work({ entryId: 'ds-a1' })]);
    expect(c!.campaign).toEqual({ name: 's1-champion', v: 2 });
    const [l] = localItems([entry('crane')], new Map());
    expect(l!.campaign).toBeNull();
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run apps/arena/test/duel-roster.test.ts`
Expected: FAIL，`expected undefined to deeply equal { name: 's1-champion', v: 2 }`

- [ ] **Step 3: 实现**

`duel-roster.ts`：
- 顶部 `import type { CampaignRef } from './board-model';`
- `RosterItem` 在 `origId` 后加：
  ```ts
  /** 出处战役（找排名、成本、作品页用）；本地角色为 null */
  campaign: CampaignRef | null;
  ```
- `localItems` 返回的每个对象加 `campaign: null`。
- `campaignItems` 里 `const base = { key, entry: { ...e, id: key }, source, origId: e.id, campaign: { name: campaign, v } };`

新建 `roster-load.ts`，把 `duel-ui.ts` 第 14–44 行的 `manifestMeta` 和 `loadRoster` 原样搬过来并 `export`：

```ts
// apps/arena/src/roster-load.ts
import { buildRoster, campaignItems, localItems, type Meta, type RosterItem } from './duel-roster';
import { campaignIndex, campaignList, campaignVersions, fighterBase, fighterIndex, loadBoard, pickVersion, type FighterEntry } from './load';

export async function manifestMeta(e: FighterEntry): Promise<Meta | null> {
  if (!e.files.includes('manifest.json')) return null;
  try {
    const r = await fetch(fighterBase(e) + 'manifest.json');
    return r.ok ? ((await r.json()) as Meta) : null;
  } catch {
    return null;
  }
}

/** 所有角色：本地 fighters/ + 每个已发布战役的最新版本（某个战役读不出来就跳过并记一条提示） */
export async function loadRoster(): Promise<{ roster: RosterItem[]; warnings: string[] }> {
  const warnings: string[] = [];
  const local = await fighterIndex();
  const meta = new Map(await Promise.all(local.map(async e => [e.id, await manifestMeta(e)] as const)));
  const names = await campaignList().catch(() => [] as string[]);
  // 新战役在前：锚点 / 基线重复时留最新那份
  const groups = await Promise.all([...names].reverse().map(async name => {
    try {
      const v = pickVersion(await campaignVersions(name), null);
      const ref = { name, v };
      const [entries, board] = await Promise.all([campaignIndex(ref), loadBoard(ref)]);
      return campaignItems(name, v, board.snapshot.tournament?.own.rules ?? null, entries, board.works);
    } catch (e) {
      warnings.push(`战役 ${name} 没能读出来，已跳过：${(e as Error).message}`);
      return [];
    }
  }));
  return { roster: buildRoster(localItems(local, meta), groups), warnings };
}
```

`duel-ui.ts`：删掉 `manifestMeta`、`loadRoster` 两个函数，加 `import { loadRoster } from './roster-load';`，并删掉不再用到的 import（`buildRoster`、`campaignItems`、`localItems`、`Meta`、`campaignList`、`campaignVersions`、`fighterBase`、`fighterIndex`、`pickVersion`、`FighterEntry`；以 `pnpm typecheck` 报的未用项为准）。

- [ ] **Step 4: 运行测试与类型检查**

Run: `pnpm vitest run apps/arena/test/duel-roster.test.ts && pnpm typecheck`
Expected: PASS；类型检查无错误（若测试里有手写的 `RosterItem` 字面量，补 `campaign: null`）

- [ ] **Step 5: 提交**

```bash
git add apps/arena/src/roster-load.ts apps/arena/src/duel-roster.ts apps/arena/src/duel-ui.ts apps/arena/test/duel-roster.test.ts
git commit -m "refactor(arena): 角色列表加载抽成 roster-load，RosterItem 带出处战役"
```

---

### Task 4: startPlay 接收已解析的角色和每边控制方式

**Files:**
- Modify: `apps/arena/src/play.ts`
- Modify: `apps/arena/src/main.ts`（旧 local/cpu/watch 改调 `startLegacyPlay`）

**Interfaces:**
- Consumes: `legacyHuman`（Task 1）
- Produces:
  - `export interface PlayOpts { entries: [FighterEntry, FighterEntry]; human: [boolean, boolean]; brains: [string | undefined, string | undefined]; seed: number | null; delay: number | null; stage: string | null; onExit?: () => void }`
  - `export async function startPlay(o: PlayOpts): Promise<void>`
  - `export async function startLegacyPlay(mode: 'local' | 'cpu' | 'watch', q: URLSearchParams, index: FighterEntry[]): Promise<void>`

这一步是重构，行为由现有浏览器用法覆盖；纯逻辑（谁是玩家）已在 Task 1 测过。验证靠类型检查 + Task 8 浏览器检查 4。

- [ ] **Step 1: 改 `play.ts`**

把 `startPlay` 签名和开头改成：

```ts
export interface PlayOpts {
  entries: [FighterEntry, FighterEntry];
  /** 哪边用键盘：P1 用 P1_KEYS，P2 用 P2_KEYS */
  human: [boolean, boolean];
  /** AI 一方的大脑：'self' 或 'generic:<风格>'；undefined = 自带 AI */
  brains: [string | undefined, string | undefined];
  seed: number | null;
  delay: number | null;
  stage: string | null;
  /** 按 Esc 时调用（对战页：回到选人）；不给则 Esc 无动作 */
  onExit?: () => void;
}

export async function startLegacyPlay(mode: 'local' | 'cpu' | 'watch', q: URLSearchParams, index: FighterEntry[]): Promise<void> {
  return startPlay({
    entries: pick(index, q), human: legacyHuman(mode),
    brains: [q.get('p1brain') ?? undefined, q.get('p2brain') ?? undefined],
    seed: q.get('seed') !== null ? Number(q.get('seed')) >>> 0 : null,
    delay: q.get('delay') !== null ? Number(q.get('delay')) : null,
    stage: q.get('stage'),
  });
}

export async function startPlay(o: PlayOpts): Promise<void> {
  const fighters = await Promise.all(o.entries.map(loadFighter));
  const seed = o.seed ?? randomSeed();
  const delay = o.delay ?? REACTION_DELAY;
  const human = o.human;
```

函数体里其余替换：
- `chooseBrain(q.get(\`p${i + 1}brain\`) ?? undefined, …)` → `chooseBrain(o.brains[i], …)`
- `loadScenery(scene, q.get('stage'))` → `loadScenery(scene, o.stage)`
- keydown 监听第一行加：`if (e.code === 'Escape' && o.onExit) { e.preventDefault(); o.onExit(); return; }`

文件顶部加 `import { legacyHuman } from './fight-model';`。

- [ ] **Step 2: 改 `main.ts` 的调用**

`return startPlay(mode, q, index);` → `return startLegacyPlay(mode, q, index);`，import 改成 `import { startLegacyPlay } from './play';`。（Task 7 会整体重写 `main.ts`，这里只保证能编译、旧行为不变。）

- [ ] **Step 3: 类型检查与全套测试**

Run: `pnpm typecheck && pnpm vitest run apps/arena/test`
Expected: 无错误，全部 PASS

- [ ] **Step 4: 提交**

```bash
git add apps/arena/src/play.ts apps/arena/src/main.ts
git commit -m "refactor(arena): startPlay 接收已解析角色与每边控制方式，旧模式走 startLegacyPlay"
```

---

### Task 5: 对战页（fight-ui）

**Files:**
- Rename: `git mv apps/arena/src/duel-ui.ts apps/arena/src/fight-ui.ts`
- Modify: `apps/arena/src/fight-ui.ts`、`apps/arena/src/style.css`

**Interfaces:**
- Consumes: `loadRoster`（Task 3）；`CTLS`、`CTL_LABEL`、`parseFight`、`fightUrl`、`humanSides`、`isLive`、`pickKey`、`FightState`（Task 1）；`startPlay`、`PlayOpts`（Task 4）；`setNavCollapsed`（Task 2）；`runDuel`、`duelSeedFromQuery`（`duel-model.ts`，不变）
- Produces: `export async function startFight(q: URLSearchParams): Promise<void>`（取代 `startDuel`）

行为：
- `live=1` 且至少一边玩家 → 不显示面板，按网址里的选择直接 `startPlay`；Esc → `location.assign(fightUrl(state))`（回选人，保留选择）。
- 否则显示选人面板。点"开打"：有玩家 → `location.assign(fightUrl(state, true))`；两边 AI → 现有 `fight()`（`runDuel` → 回放）。
- 回放中按 Esc 或点顶栏"返回选人" → 面板重新显示（现有 `change` 按钮改名"返回选人"）。
- 面板显示时导航展开；回放播放 / 实时对局时导航收起。

- [ ] **Step 1: 改名**

Run: `git mv apps/arena/src/duel-ui.ts apps/arena/src/fight-ui.ts`

- [ ] **Step 2: 改 `fight-ui.ts`**

1. 删 `BRAINS` 常量；import 改为：
   ```ts
   import { CTL_LABEL, CTLS, fightUrl, humanSides, isLive, parseFight, pickKey, type FightState } from './fight-model';
   import { duelSeedFromQuery, runDuel, type DuelSide } from './duel-model';
   import { setNavCollapsed } from './nav';
   import { startPlay } from './play';
   import { loadRoster } from './roster-load';
   ```
2. 函数改名 `startDuel` → `startFight`，开头改成：
   ```ts
   export async function startFight(q: URLSearchParams): Promise<void> {
     document.body.dataset.duel = '';
     const { roster, warnings } = await loadRoster();
     if (!roster.length) throw new Error('没有可选的角色：fighters/ 为空，也没有已发布的战役');
     const byKey = new Map(roster.map(i => [i.key, i]));
     const keys = new Set(byKey.keys());
     const groups = groupRoster(roster);
     const first = (groups[0]?.group.endsWith('正式参赛') ? groups[0]!.items[0]!.key : null) ?? roster.find(i => i.key === 'iron-tide')?.key ?? roster[0]!.key;
     const init = parseFight(q);
     init.p1 = pickKey(init.p1, keys, first);
     init.p2 = pickKey(init.p2, keys, roster.find(i => i.key !== init.p1)?.key ?? first);

     if (q.get('live') === '1' && isLive(init)) {
       setNavCollapsed(true);
       return startPlay({
         entries: [byKey.get(init.p1)!.entry, byKey.get(init.p2)!.entry],
         human: humanSides(init),
         brains: [init.p1ctl === 'human' ? undefined : init.p1ctl, init.p2ctl === 'human' ? undefined : init.p2ctl],
         seed: init.seed.trim() ? duelSeedFromQuery(init.seed) : null,
         delay: null, stage: q.get('stage'),
         onExit: () => location.assign(fightUrl(init)),
       });
     }
     // 下面是原来的面板 + 回放流程
   ```
3. 面板 HTML：标题 `<h2>对战</h2>`；控制下拉名字由 `p1brain` / `p2brain` 改为 `p1ctl` / `p2ctl`，选项：
   ```ts
   const ctls = CTLS.map(c => opt(c, CTL_LABEL[c]!)).join('');
   ```
   说明段落改成两行：
   ```html
   <p class="keys">P1：WASD 移动，J 轻 · K 重 · L 必杀 · U 防御 ｜ P2：方向键移动，小键盘 1 轻 · 2 重 · 3 必杀 · 0 防御（或 , . / M） ｜ 对局中 Esc 返回选人</p>
   <p>有玩家一方时实时开打；两边都是 AI 时网页里直接打完整场，打完自动回放（空格播放 / 暂停，←/→ 逐帧，A 分析面板）。同样的种子和选择得到同样的结果。共 ${roster.length} 个角色。</p>
   ```
4. 初值改为用 `init`：`field('p1').value = init.p1; field('p2').value = init.p2; field('p1ctl').value = init.p1ctl; field('p2ctl').value = init.p2ctl; field('seed').value = init.seed;`
5. `state()` 返回 `FightState`：`({ p1: field('p1').value, p2: field('p2').value, p1ctl: field('p1ctl').value, p2ctl: field('p2ctl').value, seed: field('seed').value })`；`syncUrl` 用 `fightUrl(state())`；change 监听的字段名换成 `p1ctl`、`p2ctl`；互换按钮里的 `['p1brain','p2brain']` 换成 `['p1ctl','p2ctl']`。
6. `fight()` 里 `brains: [s.p1brain, s.p2brain]` → `brains: [s.p1ctl, s.p2ctl]`；进回放后 `setNavCollapsed(true)`；出错显示面板时 `setNavCollapsed(false)`。
7. "开打"按钮：
   ```ts
   go.addEventListener('click', () => {
     const s = state();
     if (isLive(s)) { location.assign(fightUrl(s, true)); return; }
     void fight(field('seed').value);
   });
   ```
8. 顶栏按钮 `data-act="change"` 文字改为"返回选人"，点击处理里加 `setNavCollapsed(false)`。再加 Esc：
   ```ts
   addEventListener('keydown', e => {
     if (e.code === 'Escape' && panel.hidden) { e.preventDefault(); panel.hidden = false; setNavCollapsed(false); }
   });
   ```
9. `window.__duel` 调试句柄保持不变。

- [ ] **Step 3: 样式**

`style.css` 追加：
```css
#duel .keys { opacity: .8; font-size: 12px; }
```

- [ ] **Step 4: 类型检查与测试**

Run: `pnpm typecheck && pnpm vitest run apps/arena/test`
Expected: `main.ts` 报找不到 `./duel-ui` —— 本任务同时把 `main.ts` 的 `import { startDuel } from './duel-ui'` 改成 `import { startFight } from './fight-ui'`，`if (mode === 'duel') return startDuel(q);` 改成 `if (mode === 'duel' || mode === 'fight') return startFight(q);`。改完无错误，测试全 PASS。

- [ ] **Step 5: 提交**

```bash
git add -A apps/arena/src/fight-ui.ts apps/arena/src/duel-ui.ts apps/arena/src/main.ts apps/arena/src/style.css
git commit -m "feat(arena): 对战页——每边可选玩家 / 自带 AI / 通用 AI，有玩家实时开打，全 AI 生成回放"
```

---

### Task 6: 角色首页与角色页

**Files:**
- Create: `apps/arena/src/roster-model.ts`、`apps/arena/src/roster-ui.ts`、`apps/arena/src/character-model.ts`、`apps/arena/src/character-ui.ts`、`apps/arena/src/move-table.ts`
- Modify: `apps/arena/src/work-ui.ts`（`moveTable` 改为从 `move-table.ts` import）、`apps/arena/index.html`（加 `<main id="roster" hidden></main>` 和 `<main id="character" hidden></main>`）、`apps/arena/src/style.css`
- Test: `apps/arena/test/roster-model.test.ts`、`apps/arena/test/character-model.test.ts`

**Interfaces:**
- Consumes: `loadRoster`、`RosterItem.campaign`（Task 3）；`groupRoster`（`duel-roster.ts`）；`fightUrl`（Task 1）；`moveRows`、`workHref`（`work-model.ts`）；`loadBoard`、`loadFighter`、`fighterBase`（`load.ts`）；`mdToHtml`（`md.ts`）；`FighterView`、`createStage`、`loadFighterAsset`（`@arena/render`）；`overlayAt`（`overlay.ts`）、`drawOverlay`（`preview-mode.ts` 里的画圆函数；本任务把它 `export` 并改为返回所建网格 `Mesh | null`，`startPreview` 里的调用忽略返回值）
- Produces:
  - `export const characterHref: (key: string) => string`（`roster-model.ts`）
  - `export function rosterCardsHtml(groups: { group: string; items: RosterItem[] }[]): string`
  - `export function actionOptions(lengths: Record<string, number>, slots: string[]): { value: string; label: string }[]`（`character-model.ts`；value 是动画组名）
  - `export interface CharacterHeader { name: string; model: string | null; host: string | null; source: string; rate: number | null; cost: string | null; workHref: string | null }`
  - `export function characterHeader(item: RosterItem, work: BoardWork | null): CharacterHeader`
  - `export const fightHref: (key: string) => string`
  - `export function moveTable(rows: MoveRow[], hasUsage: boolean, opts?: { clickable?: Set<string> }): string`（`move-table.ts`；可点行带 `data-slot`）
  - `export async function startRoster(): Promise<void>`、`export async function startCharacter(q: URLSearchParams): Promise<void>`

- [ ] **Step 1: 写失败的测试**

```ts
// apps/arena/test/roster-model.test.ts
import { describe, it, expect } from 'vitest';
import { characterHref, rosterCardsHtml } from '../src/roster-model';
import type { RosterItem } from '../src/duel-roster';

const item = (o: Partial<RosterItem>): RosterItem => ({
  key: 'k', entry: { id: 'k', files: [] }, name: 'N', model: null, group: 'G', label: 'N', source: null, dedupe: false, origId: 'k', campaign: null, ...o,
});

describe('角色首页卡片', () => {
  it('角色链接里的键要编码（战役键带冒号）', () => {
    expect(characterHref('s1-champion:ds-a1')).toBe('?mode=character&key=s1-champion%3Ads-a1');
  });
  it('分组标题、卡片名、模型、出处；本地角色写"本地"；转义', () => {
    const h = rosterCardsHtml([
      { group: 'S1 正式参赛', items: [item({ key: 's1-champion:a', name: '雷虎', model: 'deepseek-v4.1-flash', source: 's1-champion v2 · rules-0.5' })] },
      { group: '参考 · 本地', items: [item({ key: 'crane', name: '<纸鹤>' })] },
    ]);
    expect(h).toContain('<h2>S1 正式参赛</h2>');
    expect(h).toContain('href="?mode=character&amp;key=s1-champion%3Aa"');
    expect(h).toContain('雷虎');
    expect(h).toContain('deepseek-v4.1-flash');
    expect(h).toContain('s1-champion v2 · rules-0.5');
    expect(h).toContain('&lt;纸鹤&gt;');
    expect(h).toMatch(/&lt;纸鹤&gt;[\s\S]*本地/);
  });
  it('没有模型就不显示模型行', () => {
    expect(rosterCardsHtml([{ group: 'G', items: [item({})] }])).not.toContain('class="model"');
  });
});
```

```ts
// apps/arena/test/character-model.test.ts
import { describe, it, expect } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { actionOptions, characterHeader, fightHref } from '../src/character-model';
import type { RosterItem } from '../src/duel-roster';
import { moveRows } from '../src/work-model';

const item = (o: Partial<RosterItem>): RosterItem => ({
  key: 'k', entry: { id: 'k', files: [] }, name: 'N', model: null, group: 'G', label: 'N', source: null, dedupe: false, origId: 'k', campaign: null, ...o,
});

describe('角色页', () => {
  it('动作列表：待机在前，只列存在的招式槽，再列其他公共动作', () => {
    const lengths = { idle: 40, walk_f: 30, move_5L: 20, move_5H: 28, hit: 12 };
    expect(actionOptions(lengths, ['5L', '5H', '2L'])).toEqual([
      { value: 'idle', label: '待机' },
      { value: 'move_5L', label: '5L' },
      { value: 'move_5H', label: '5H' },
      { value: 'walk_f', label: 'walk_f' },
      { value: 'hit', label: 'hit' },
    ]);
  });
  it('本地角色头部：出处"本地"，没有得分和作品页链接', () => {
    expect(characterHeader(item({ name: '纸鹤' }), null)).toEqual({ name: '纸鹤', model: null, host: null, source: '本地', rate: null, cost: null, workHref: null });
  });
  it('战役作品头部：得分率、成本、作品页链接', () => {
    const work = { name: '雷虎', author: { model: 'deepseek-v4.1-flash', host: 'opencode' }, own: { rate: 0.5 }, cost: { total: 98, budget: 100 } } as never;
    const h = characterHeader(item({ name: '雷虎', source: 's1-champion v2', campaign: { name: 's1-champion', v: 2 }, origId: 'ds-a1' }), work);
    expect(h).toMatchObject({ model: 'deepseek-v4.1-flash', host: 'opencode', source: 's1-champion v2', rate: 0.5, cost: '98 / 100' });
    expect(h.workHref).toContain('campaign=s1-champion');
    expect(h.workHref).toContain('entry=ds-a1');
  });
  it('"用它对战"链接', () => expect(fightHref('c:a')).toBe('?mode=fight&p1=c%3Aa'));
  it('没有使用统计、没有成本（本地角色）时招式表只出帧数据', () => {
    const def = makeTestFighter('t');
    const rows = moveRows(def, null, null);
    expect(rows.length).toBe(Object.keys(def.moves).length + 1);
    expect(rows.every(r => r.uses === null && r.cost === null && r.flags.length === 0)).toBe(true);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run apps/arena/test/roster-model.test.ts apps/arena/test/character-model.test.ts`
Expected: FAIL，找不到模块

- [ ] **Step 3: 实现纯模块**

```ts
// apps/arena/src/roster-model.ts
import type { RosterItem } from './duel-roster';

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const characterHref = (key: string) => `?${new URLSearchParams({ mode: 'character', key }).toString()}`;

export function rosterCardsHtml(groups: { group: string; items: RosterItem[] }[]): string {
  return groups.map(g => `<section class="roster-group"><h2>${esc(g.group)}</h2><div class="cards">${g.items.map(i => `
    <a class="card char-card" href="${esc(characterHref(i.key))}">
      <b>${esc(i.name)}</b>
      ${i.model ? `<span class="model">${esc(i.model)}</span>` : ''}
      <small>${esc(i.source ?? '本地')}</small>
    </a>`).join('')}</div></section>`).join('');
}
```

```ts
// apps/arena/src/character-model.ts
import type { BoardWork } from '@arena/eval';
import type { RosterItem } from './duel-roster';
import { workHref } from './work-model';

export function actionOptions(lengths: Record<string, number>, slots: string[]): { value: string; label: string }[] {
  const out = [{ value: 'idle', label: '待机' }];
  for (const s of slots) if (lengths[`move_${s}`]) out.push({ value: `move_${s}`, label: s });
  for (const g of Object.keys(lengths)) if (g !== 'idle' && !g.startsWith('move_')) out.push({ value: g, label: g });
  return out;
}

export interface CharacterHeader { name: string; model: string | null; host: string | null; source: string; rate: number | null; cost: string | null; workHref: string | null }

export function characterHeader(item: RosterItem, work: BoardWork | null): CharacterHeader {
  return {
    name: item.name,
    model: work?.author?.model ?? item.model,
    host: work?.author?.host ?? null,
    source: item.source ?? '本地',
    rate: work?.own?.rate ?? null,
    cost: work?.cost ? `${work.cost.total} / ${work.cost.budget}` : null,
    workHref: item.campaign && work ? workHref(item.campaign, item.origId) : null,
  };
}

export const fightHref = (key: string) => `?${new URLSearchParams({ mode: 'fight', p1: key }).toString()}`;
```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm vitest run apps/arena/test/roster-model.test.ts apps/arena/test/character-model.test.ts`
Expected: PASS

- [ ] **Step 5: 抽出 `move-table.ts`**

把 `work-ui.ts` 里的 `esc`（同实现）、`num`、`signed`、`moveTable` 搬到 `move-table.ts` 并导出；`moveTable` 加第三个参数 `opts?: { clickable?: Set<string> }`：行的 `<tr>` 上，`opts?.clickable?.has(r.slot)` 时加 `data-slot="${esc(r.slot)}"` 并给 class 加 `clickable`。`work-ui.ts` 改为 `import { moveTable } from './move-table';`，删掉本地副本（`esc`、`num`、`signed` 若 `work-ui.ts` 其他地方还用，则一并从 `move-table.ts` 导出再 import）。

- [ ] **Step 6: 实现 `roster-ui.ts`**

```ts
// apps/arena/src/roster-ui.ts
import { groupRoster } from './duel-roster';
import { loadRoster } from './roster-load';
import { rosterCardsHtml } from './roster-model';

export async function startRoster(): Promise<void> {
  document.body.dataset.mode = 'roster';
  const root = document.getElementById('roster')!;
  root.hidden = false;
  root.innerHTML = '<p class="note">读取角色…</p>';
  const { roster, warnings } = await loadRoster();
  root.innerHTML = `
    ${warnings.map(w => `<p class="warn">${w.replace(/</g, '&lt;')}</p>`).join('')}
    <h1>角色</h1>
    <p class="note">共 ${roster.length} 个角色。点卡片看外形、招式和设计说明；去"对战"选两个角色开打。</p>
    ${rosterCardsHtml(groupRoster(roster))}`;
}
```

- [ ] **Step 7: 实现 `character-ui.ts`**

```ts
// apps/arena/src/character-ui.ts
import { Engine, Scene, Vector3, type Mesh } from '@babylonjs/core';
import { createStage, FighterView, loadFighterAsset } from '@arena/render';
import { ALL_SLOTS, type BakedMove } from '@arena/spec';
import { pct } from './board-model';
import { actionOptions, characterHeader, fightHref } from './character-model';
import { loadBoard, loadFighter, fighterBase } from './load';
import { mdToHtml } from './md';
import { moveTable } from './move-table';
import { overlayAt } from './overlay';
import { drawOverlay } from './preview-mode';
import { loadRoster } from './roster-load';
import { moveRows } from './work-model';

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const VIEWS: Record<string, [number, number, number] | null> = { turn: null, front: [4, 1.0, 0], side: [0, 1.0, 4], back: [-4, 1.0, 0] };
const VIEW_LABEL: Record<string, string> = { turn: '转台', front: '正面', side: '侧面', back: '背面' };

export async function startCharacter(q: URLSearchParams): Promise<void> {
  document.body.dataset.mode = 'character';
  const root = document.getElementById('character')!;
  root.hidden = false;
  const key = q.get('key') ?? '';
  const { roster } = await loadRoster();
  const item = roster.find(i => i.key === key);
  if (!item) { root.innerHTML = `<p>没有角色 "${esc(key)}"。<a href="?mode=roster">回到角色列表</a></p>`; return; }

  const fighter = await loadFighter(item.entry);
  const board = item.campaign ? await loadBoard(item.campaign).catch(() => null) : null;
  const work = board?.works.find(w => w.entryId === item.origId) ?? null;
  const h = characterHeader(item, work);
  const e = item.entry;
  const design = e.files.includes('DESIGN.md') ? await fetch(fighterBase(e) + 'DESIGN.md').then(r => (r.ok ? r.text() : null)).catch(() => null) : null;
  const frames = e.files.includes('frames.json') ? await fetch(fighterBase(e) + 'frames.json').then(r => (r.ok ? r.json() : null)).catch(() => null) as { moves: Record<string, BakedMove | undefined> } | null : null;
  const slots = ALL_SLOTS.filter(s => fighter.def.moves[s]);
  const rows = moveRows(fighter.def, work?.cost ?? null, null);

  root.innerHTML = `
    <div class="char-stage"><canvas id="char-view"></canvas>
      <div class="char-ctl">
        ${Object.keys(VIEWS).map(v => `<button data-view="${v}">${VIEW_LABEL[v]}</button>`).join('')}
        <select name="action"></select>
        <label><input type="checkbox" name="hitbox"> 显示判定圆</label>
      </div>
    </div>
    <div class="char-info">
      <h1>${esc(h.name)}</h1>
      <div class="work-meta">
        ${h.model ? `<span>${esc(h.model)}${h.host ? ` / ${esc(h.host)}` : ''}</span>` : ''}
        <span>${esc(h.source)}</span>
        ${h.rate !== null ? `<span>得分率 <b>${pct(h.rate)}</b></span>` : ''}
        ${h.cost ? `<span>成本 ${esc(h.cost)}</span>` : ''}
        ${h.workHref ? `<a href="${esc(h.workHref)}">在排名中查看</a>` : ''}
        <a class="btn" href="${esc(fightHref(item.key))}">用它对战</a>
      </div>
      <h2>招式</h2>${moveTable(rows, false, { clickable: new Set(slots) })}
      <h2>设计说明</h2>${design !== null ? mdToHtml(design) : '<p class="note">没有提交设计说明。</p>'}
    </div>`;

  const canvas = root.querySelector('#char-view') as HTMLCanvasElement;
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
  addEventListener('resize', () => engine.resize());
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const { camera, shadow } = createStage(scene, { shadows: true });
  const fv = new FighterView(scene, await loadFighterAsset(scene, fighter.glbUrl), 'c_', { hideProjectiles: false });
  if (shadow) for (const m of fv.root.getChildMeshes()) shadow.addShadowCaster(m);
  fv.place(0, 0, 1);

  const sel = root.querySelector('[name="action"]') as HTMLSelectElement;
  sel.innerHTML = actionOptions(fv.lengths, slots).map(o => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('');
  const hitbox = root.querySelector('[name="hitbox"]') as HTMLInputElement;
  let view = 'turn', angle = 0, frame = 0, overlay: Mesh | null = null;

  const setView = (v: string) => {
    view = v;
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-view]')) b.classList.toggle('cur', b.dataset.view === v);
    const p = VIEWS[v];
    if (p) { fv.root.rotation.y = 0; camera.position.set(p[0], p[1], p[2]); }
    else camera.position.set(0, 1.3, 5.2);
    camera.setTarget(new Vector3(0, 1.0, 0));
  };
  root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view!)));
  sel.addEventListener('change', () => { frame = 0; });
  // 判定圆画在固定平面上，转台时会和角色错开：勾选时离开转台
  hitbox.addEventListener('change', () => { if (hitbox.checked && view === 'turn') setView('side'); });
  root.querySelector('.moves')!.addEventListener('click', ev => {
    const slot = (ev.target as HTMLElement).closest<HTMLElement>('tr[data-slot]')?.dataset.slot;
    if (slot) { sel.value = `move_${slot}`; frame = 0; canvas.scrollIntoView({ behavior: 'smooth' }); }
  });
  setView('turn');

  let last = performance.now(), acc = 0;
  engine.runRenderLoop(() => {
    const now = performance.now(), dt = (now - last) / 1000;
    last = now;
    if (view === 'turn') fv.root.rotation.y = (angle += dt * 0.6);
    acc += dt;
    const group = sel.value;
    const len = fv.lengths[group] ?? 1;
    while (acc >= 1 / 30) { acc -= 1 / 30; frame = (frame + 1) % len; }
    fv.show({ group, frame });
    overlay?.dispose();
    overlay = null;
    const b = group.startsWith('move_') ? frames?.moves[group.slice(5)] : undefined;
    if (hitbox.checked && view !== 'turn' && b) overlay = drawOverlay(scene, overlayAt(b, frame + 1));
    scene.render();
  });
}
```

`preview-mode.ts` 的改动：`function drawOverlay(scene: Scene, circles: OverlayCircle[]): void` → `export function drawOverlay(scene: Scene, circles: OverlayCircle[]): Mesh | null`，空列表 `return null`，末尾 `return mesh;`（`Mesh` 从 `@babylonjs/core` 以 type 导入）。

- [ ] **Step 8: HTML 与样式**

`index.html` 在 `main#board` 旁加 `<main id="roster" hidden></main>` 和 `<main id="character" hidden></main>`。

`style.css` 追加：
```css
body[data-mode="roster"], body[data-mode="character"] { overflow: auto; background: #111; }
body[data-mode="roster"] #view, body[data-mode="roster"] #hud, body[data-mode="roster"] #help, body[data-mode="roster"] #seed,
body[data-mode="character"] #view, body[data-mode="character"] #hud, body[data-mode="character"] #help, body[data-mode="character"] #seed { display: none; }
#roster, #character { max-width: 1200px; margin: 0 auto; padding: 16px 24px 48px; }
.char-card { display: flex; flex-direction: column; gap: 4px; text-decoration: none; color: inherit; }
.char-card .model { font-size: 12px; color: #9bd; }
.char-card small { opacity: .6; }
.char-stage { position: relative; height: 56vh; min-height: 360px; background: #000; }
#char-view { width: 100%; height: 100%; display: block; }
.char-ctl { position: absolute; left: 12px; bottom: 12px; display: flex; gap: 6px; align-items: center; background: rgba(0,0,0,.6); padding: 6px 8px; }
.char-ctl button.cur { outline: 2px solid #6af; }
.moves tr.clickable { cursor: pointer; }
.moves tr.clickable:hover { background: #223; }
.work-meta a.btn { padding: 4px 12px; background: #246; border: 1px solid #6af; }
```
（`.cards` 网格已有，见 `style.css` 现有 `.cards` 规则。）

- [ ] **Step 9: 类型检查与测试**

Run: `pnpm typecheck && pnpm vitest run apps/arena/test`
Expected: 无错误，全部 PASS（`main.ts` 还没接新页面，本任务不需要浏览器检查）

- [ ] **Step 10: 提交**

```bash
git add apps/arena/src/roster-model.ts apps/arena/src/roster-ui.ts apps/arena/src/character-model.ts apps/arena/src/character-ui.ts apps/arena/src/move-table.ts apps/arena/src/work-ui.ts apps/arena/src/preview-mode.ts apps/arena/index.html apps/arena/src/style.css apps/arena/test/roster-model.test.ts apps/arena/test/character-model.test.ts
git commit -m "feat(arena): 角色首页与角色页（转台 / 三视图、动作循环、招式表、设计说明）"
```

---

### Task 7: main.ts 路由接线 + Esc 菜单只留给旧网址

**Files:**
- Modify: `apps/arena/src/main.ts`

**Interfaces:**
- Consumes: `routeOf`（Task 2）、`mountNav`（Task 2）、`startFight`（Task 5）、`startRoster`、`startCharacter`（Task 6）、`startLegacyPlay`（Task 4）
- Produces: 无（入口）

- [ ] **Step 1: 重写 `main()`**

```ts
import { startBoard } from './board-ui';
import { startBlind } from './blind-ui';
import { startCharacter } from './character-ui';
import { startFight } from './fight-ui';
import { campaignIndex, fighterIndex, loadBoard, resolveCampaign } from './load';
import { mountMenu } from './menu';
import { mountNav } from './nav';
import { startLegacyPlay } from './play';
import { startPreview } from './preview-mode';
import { startReplay } from './replay-ui';
import { startRoster } from './roster-ui';
import { routeOf } from './routes';
import { startWork } from './work-ui';

async function main(): Promise<void> {
  const q = new URLSearchParams(location.search);
  const route = routeOf(q);
  const legacyPlay = route === 'local' || route === 'cpu' || route === 'watch';
  mountNav(route, q, { collapsed: legacyPlay || (route === 'fight' && q.get('live') === '1') });
  if (route === 'roster') return startRoster();
  if (route === 'character') return startCharacter(q);
  if (route === 'fight') return startFight(q);
  if (route === 'board') return startBoard(q);
  if (route === 'work') return startWork(q);
  if (route === 'blind') return startBlind(q);
  const ref = q.get('campaign') ? await resolveCampaign(q.get('campaign')!, q.get('v')) : null;
  const index = ref ? await campaignIndex(ref) : await fighterIndex();
  if (route === 'preview') return startPreview(q, index);
  if (route === 'replay') { await startReplay(q, index, ref ? { ref, board: await loadBoard(ref) } : null); return; }
  mountMenu(index, q);                     // Esc 设置菜单只在旧 local / cpu / watch 网址下保留
  document.body.dataset.mode = route;
  return startLegacyPlay(route, q, index);
}
```

`main().catch(...)` 部分保持不变。注意：原来 `mode=duel` 和 `mode=replay` 也会挂 Esc 菜单；现在不挂——对战页的 Esc 已改为返回选人，回放页 Esc 原本只是打开菜单，导航栏已取代它。

- [ ] **Step 2: 类型检查与全套测试**

Run: `pnpm typecheck && pnpm test`
Expected: 无错误，全部 PASS

- [ ] **Step 3: 提交**

```bash
git add apps/arena/src/main.ts
git commit -m "feat(arena): 按路由表分派页面，根地址进角色首页，各页挂导航"
```

---

### Task 8: 浏览器检查

**Files:** 无新文件（发现问题就地修，修复各自提交）

开发服务器：在工作树里起 `pnpm -C E:/fightinggame-nav --filter @arena/app dev --port 5192`（5190 被 webgame 占用，5191 是主目录的服务器，不要停它）。工作树的 `apps/arena/public/campaigns` 若没有 S1 数据，先确认 `git status` 里 `public/campaigns/s1-champion` 已随 main 提交存在。

- [ ] **检查 1：** 打开 `http://127.0.0.1:5192/` → 顶部导航四项，"角色"高亮；"S1 正式参赛"组在最前，有雷虎、Zhu Nuo 两张卡，下面是"参考 · …"组。
- [ ] **检查 2：** 点雷虎 → 角色页：默认转台慢转；正面 / 侧面 / 背面切换相机正确；动作下拉选 5H 循环播放；勾"显示判定圆"出现圆；点招式表 2L 行 → 下拉切到 2L 并播放；设计说明渲染；"在排名中查看"打开 `mode=work` 作品页。
- [ ] **检查 3：** 点"用它对战" → 对战页 P1 为雷虎；P2 选 Zhu Nuo，两边"自带 AI" → 开打 → 生成并回放；按 Esc → 面板回来，选择保留；网址含 `p1ctl=self&p2ctl=self`。
- [ ] **检查 4：** P1 设"玩家（键盘）"、P2 自带 AI → 开打 → 整页进入 `live=1` 实时对局，导航收起成 ☰；按 D / J 角色移动出招（战役角色正常加载）；Esc 回到选人。再试 P1 自带 AI、P2 玩家：方向键控制 P2。
- [ ] **检查 5：** 旧网址照常：`?mode=duel&p1=iron-tide&p2=crane`（进对战页，两边自带 AI）、`?mode=board`、`?mode=work&campaign=s1-champion&entry=<雷虎条目 id>`、`?mode=preview&p1=iron-tide&view=front`（没有导航栏）、`?mode=local`（Esc 菜单仍可用）。`?mode=fight&hidenav=1` 无导航。
- [ ] **检查 6：** 以上全程控制台无报错（`read_console_messages` onlyErrors）。

- [ ] **收尾：** `pnpm typecheck && pnpm test` 全绿；截图首页、角色页、对战页给用户。不合并、不推送，等用户确认。
