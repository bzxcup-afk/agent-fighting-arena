import { beforeAll, describe, it, expect } from 'vitest';
import { BALANCE_VERSION } from '@arena/spec';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { campaignDir } from '../src/campaign';
import { collectWorks, runTournament } from '../src/tournament';
import { modelScores, workScores } from '../src/score';
import { entryId, publishCampaign, resultId, type Board } from '../src/publish';
import { loadPool } from '@arena/agent-kit';
import { rewritePoolHash, setup, writePoolFor } from './fixtures';

const OPTS = { iterations: 200, seed: 7, now: () => new Date('2026-11-29T00:00:00Z'), publisher: { commit: 'pub', dirty: false } };
/** 路径在 JSON 里的写法（Windows 反斜杠会被转义） */
const jsonPath = (p: string) => JSON.stringify(p).slice(1, -1);
const replayFile = (c: { cfg: unknown }, mode: string, i: number) => join(campaignDir(c.cfg as never), `tournament-${mode}`, 'matches', `${i}.json`);

/** 循环赛只真跑一次（每种模式组合各一份模板），每个测试拷一份独立的战役根目录再改 */
const templates = new Map<string, Promise<string>>();
function template(modes: ('own' | 'generic')[]): Promise<string> {
  const k = modes.join('+');
  if (!templates.has(k)) templates.set(k, (async () => {
    const s = setup();
    const works = await collectWorks(s.cfg as never, { anchorsDir: s.anchors });
    for (const mode of modes) {
      await runTournament(works, { mode, repeats: 1, startXs: [1500, 2500], seed: 1, workers: 0, outDir: join(campaignDir(s.cfg as never), `tournament-${mode}`) });
    }
    return s.root;
  })());
  return templates.get(k)!;
}

async function campaign(modes: ('own' | 'generic')[] = ['own']) {
  const src = await template(modes);
  const root = mkdtempSync(join(tmpdir(), 'pubc-'));
  cpSync(src, root, { recursive: true });
  const s = setup();
  const cfg = { ...s.cfg, root };
  const a1 = { sub: join(root, 'old', 'a1', '.arena', 'submission', 'fox'), hash: s.a1.hash };
  const anchors = join(root, 'anchors');
  const publicDir = mkdtempSync(join(tmpdir(), 'pub-'));
  const ledgerDir = mkdtempSync(join(tmpdir(), 'ledger-'));
  return { root, cfg, anchors, a1, publicDir, ledgerDir, pub: join(publicDir, 'campaigns', 'c1') };
}
const read = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;
type C = Awaited<ReturnType<typeof campaign>>;
const publish = (c: C, extra: object = {}) =>
  publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ledgerDir: c.ledgerDir, ...OPTS, ...extra });
const boardOf = async (c: C, extra: object = {}) => (await publish(c, extra)).board;

describe('entryId', () => {
  it('作品键转成 URL 与文件名都安全的 id，且不同键不同 id', () => {
    expect(entryId('deepseek@claude/lure-and-punish/a1')).toBe('deepseek-claude-lure-and-punish-a1');
    expect(entryId('anchor/silk-fox')).toBe('anchor-silk-fox');
    expect(entryId('A/t/a1')).not.toBe(entryId('B/t/a1'));
  });
});

describe('publishCampaign', () => {
  // 合成循环赛串行跑，满负载时较慢：模板在这里一次建好，单个测试只做拷贝与发布
  beforeAll(async () => { await Promise.all([template([]), template(['own']), template(['own', 'generic'])]); }, 180_000);

  it('同名角色的两件作品各有自己的条目和产物目录', async () => {
    const c = await campaign();
    const board = await boardOf(c);
    const fox = board.works.filter(w => w.fighterId === 'fox');
    expect(fox.map(w => w.entryId).sort()).toEqual(['A-t-a1', 'B-t-a1']);
    const idx = read<{ id: string; files: string[]; base: string }[]>(join(c.pub, 'v1', 'fighters.json'));
    expect(idx.map(e => e.id).sort()).toEqual(['A-t-a1', 'B-t-a1', 'anchor-anc']);
    for (const e of idx) {
      expect(e.base).toBe(`/campaigns/c1/v1/fighters/${e.id}/`);
      for (const f of ['fighter.glb', 'frames.json', 'anim.json', 'moves.json']) expect(existsSync(join(c.pub, 'v1', 'fighters', e.id, f)), `${e.id}/${f}`).toBe(true);
    }
    expect(readFileSync(join(c.pub, 'v1', 'fighters', 'A-t-a1', 'fighter.glb'), 'utf8')).toBe('glb a');
    expect(readFileSync(join(c.pub, 'v1', 'fighters', 'B-t-a1', 'fighter.glb'), 'utf8')).toBe('glb b');
  });

  it('每场对局都有摘要（含起始距离、种子）和拷贝的回放', async () => {
    const c = await campaign();
    const board = await boardOf(c);
    // 3 件作品，有序对 6 组 × 2 个起始距离 × 1 个种子
    expect(board.matches.own).toHaveLength(12);
    expect(new Set(board.matches.own.map(m => m.startX))).toEqual(new Set([1500, 2500]));
    for (const m of board.matches.own) {
      const rep = read<{ job: { index: number; seed: number }; record: unknown }>(join(c.pub, 'v1', 'own', `${m.index}.json`));
      expect(rep.job.index).toBe(m.index);
      expect(rep.job.seed).toBe(m.seed);
    }
    expect(board.matches.generic).toBeNull();
    expect(board.models.generic).toBeNull();
    expect(board.works.every(w => w.generic === null)).toBe(true);
  });

  it('分数与 score 命令同口径：模型分、作品分、哈希', async () => {
    const c = await campaign(['own', 'generic']);
    const board = await boardOf(c);
    const own = read<{ works: never[]; results: never[] }>(join(campaignDir(c.cfg as never), 'tournament-own', 'summary.json'));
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
    await expect(publish(c)).rejects.toThrow(/出错/);
  });

  it('循环赛的作品集合与当前战役不一致：拒绝发布', async () => {
    const c = await campaign();
    const f = join(campaignDir(c.cfg as never), 'tournament-own', 'summary.json');
    const s = read<{ works: { key: string }[] }>(f);
    s.works = s.works.filter(w => w.key !== 'B/t/a1');
    writeFileSync(f, JSON.stringify(s));
    await expect(publish(c)).rejects.toThrow(/不一致/);
  });

  it('没跑自带 AI 循环赛：拒绝发布', async () => {
    const c = await campaign([]);
    await expect(publish(c)).rejects.toThrow(/自带 AI/);
  });

  it('回放去掉本机路径：job 两边只留作品键（和 AI、锚点的平衡版本），board 与回放里都没有本机目录', async () => {
    const c = await campaign(['own', 'generic']);
    const board = await boardOf(c);
    for (const mode of ['own', 'generic'] as const) {
      for (const f of readdirSync(join(c.pub, 'v1', mode))) {
        const text = readFileSync(join(c.pub, 'v1', mode, f), 'utf8');
        expect(text).not.toContain(jsonPath(tmpdir()));
        const rep = JSON.parse(text) as { job: { p1: Record<string, unknown> } };
        const p1 = rep.job.p1 as { key: string };
        const keys = Object.keys(p1).filter(k => k !== 'balance').sort(); // 锚点那边带冻结时的平衡版本
        expect(keys).toEqual(mode === 'own' ? ['key'] : ['brain', 'key']);
        if ('balance' in p1) expect(p1.key.startsWith('anchor/')).toBe(true);
      }
    }
    expect(JSON.stringify(board)).not.toContain(jsonPath(tmpdir()));
  });

  it('溯源：规则、平衡版本、D、循环赛参数、引擎状态、作品的内容哈希与构建环境', async () => {
    const c = await campaign(['own', 'generic']);
    const board = await boardOf(c);
    const t = board.snapshot.tournament;
    expect(t.own).toMatchObject({ rules: 'rules-0.5', balance: BALANCE_VERSION, delay: 10, startXs: [1500, 2500], repeats: 1, seed: 1, engine: null, matches: 12 });
    expect(t.own.replayDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(t.generic!.replayDigest).not.toBe(t.own.replayDigest);
    expect(board.snapshot).toMatchObject({ publishedAt: '2026-11-29T00:00:00.000Z', publisher: { commit: 'pub', dirty: false }, bootstrap: { iterations: 200, seed: 7 } });
    const a1 = board.works.find(w => w.key === 'A/t/a1')!;
    const m = board.matches.own.find(x => x.p1 === 'A/t/a1')!;
    const rep = read<{ record: { p1: { packHash: string; brainHash: string } } }>(join(c.pub, 'v1', 'own', `${m.index}.json`));
    expect(a1.prov).toMatchObject({ packHash: rep.record.p1.packHash, brainHash: rep.record.p1.brainHash });
    // 合成夹具的 attempt.json 没有 builder / image 字段
    expect(a1.prov).toMatchObject({ hashVersion: 2, builder: null, image: null, imageId: null });
    expect(board.works.find(w => w.key === 'anchor/anc')!.prov.hashVersion).toBeNull();
  });

  it('summary.json 里有引擎状态时原样记进溯源', async () => {
    const c = await campaign();
    const f = join(campaignDir(c.cfg as never), 'tournament-own', 'summary.json');
    writeFileSync(f, JSON.stringify({ ...read<object>(f), engine: { commit: 'eng', dirty: true } }));
    const board = await boardOf(c);
    expect(board.snapshot.tournament.own.engine).toEqual({ commit: 'eng', dirty: true });
  });

  it('回放里的内容哈希与当前作品不一致：拒绝发布', async () => {
    const c = await campaign();
    const f = replayFile(c, 'own', 3);
    const rep = read<{ record: { p1: { packHash: string } } }>(f);
    rep.record.p1.packHash = '0'.repeat(64);
    writeFileSync(f, JSON.stringify(rep));
    await expect(publish(c)).rejects.toThrow(/帧表内容哈希.*不一致/);

    const d = await campaign(['own', 'generic']);
    const g = replayFile(d, 'generic', 0);
    const rg = read<{ record: { p2: { brainHash: string } } }>(g);
    rg.record.p2.brainHash = 'f'.repeat(64);
    writeFileSync(g, JSON.stringify(rg));
    await expect(publish(d)).rejects.toThrow(/AI 哈希.*不一致/);
  });

  it('各场对局的规则 / 平衡版本 / D 不一致：拒绝发布', async () => {
    const c = await campaign();
    const f = replayFile(c, 'own', 5);
    const rep = read<{ record: { delay: number } }>(f);
    rep.record.delay = 8;
    writeFileSync(f, JSON.stringify(rep));
    await expect(publish(c)).rejects.toThrow(/delay 不一致/);
  });

  it('赛果 id：与发布时间、发布者无关；对局结果一变就变', async () => {
    const c = await campaign();
    const a = await boardOf(c);
    const b = await boardOf(c, { now: () => new Date('2030-01-01T00:00:00Z'), publisher: null });
    expect(a.snapshot.id).toMatch(/^[0-9a-f]{64}$/);
    expect(b.snapshot.id).toBe(a.snapshot.id);
    expect(resultId(a)).toBe(a.snapshot.id);
    const changed: Board = { ...a, matches: { ...a.matches, own: a.matches.own.map((m, i) => (i === 0 ? { ...m, frames: m.frames + 1 } : m)) } };
    expect(resultId(changed)).not.toBe(a.snapshot.id);
  });

  it('第一次发布是 v1：版本目录、versions.json、战役列表、账本', async () => {
    const c = await campaign();
    const r = await publish(c);
    expect(r).toMatchObject({ v: 1, status: 'new' });
    expect(r.board.snapshot.v).toBe(1);
    expect(read<Board>(join(c.pub, 'v1', 'board.json')).snapshot.id).toBe(r.board.snapshot.id);
    expect(read<{ v: number; id: string }[]>(join(c.pub, 'versions.json'))).toEqual([
      { v: 1, id: r.board.snapshot.id, publishedAt: '2026-11-29T00:00:00.000Z', publisher: { commit: 'pub', dirty: false } },
    ]);
    expect(read<string[]>(join(c.publicDir, 'campaigns', 'index.json'))).toEqual(['c1']);
    const ledger = read<{ name: string; versions: { v: number; id: string; works: { key: string; packHash: string }[]; tournament: { own: { replayDigest: string } } }[] }>(join(c.ledgerDir, 'c1.json'));
    expect(ledger.name).toBe('c1');
    expect(ledger.versions).toHaveLength(1);
    expect(ledger.versions[0]).toMatchObject({ v: 1, id: r.board.snapshot.id });
    expect(ledger.versions[0]!.works.map(w => w.key).sort()).toEqual(['A/t/a1', 'B/t/a1', 'anchor/anc']);
    expect(ledger.versions[0]!.tournament.own.replayDigest).toBe(r.board.snapshot.tournament.own.replayDigest);
  });

  it('赛果没变：不生成新版本，返回已有的 v1', async () => {
    const c = await campaign();
    await publish(c);
    const r = await publish(c, { now: () => new Date('2030-01-01T00:00:00Z') });
    expect(r).toMatchObject({ v: 1, status: 'unchanged' });
    expect(r.board.snapshot.publishedAt).toBe('2026-11-29T00:00:00.000Z');
    expect(readdirSync(c.pub).sort()).toEqual(['v1', 'versions.json']);
  });

  it('赛果变了：生成 v2，v1 原封不动；账本追加一条', async () => {
    const c = await campaign();
    const r1 = await publish(c);
    const before = readFileSync(join(c.pub, 'v1', 'board.json'), 'utf8');
    const r2 = await publish(c, { pricingSource: 'other' });
    expect(r2).toMatchObject({ v: 2, status: 'new' });
    expect(r2.board.snapshot.id).not.toBe(r1.board.snapshot.id);
    expect(readFileSync(join(c.pub, 'v1', 'board.json'), 'utf8')).toBe(before);
    expect(read<{ base: string }[]>(join(c.pub, 'v2', 'fighters.json'))[0]!.base).toMatch(/^\/campaigns\/c1\/v2\/fighters\//);
    expect(read<{ v: number }[]>(join(c.pub, 'versions.json')).map(e => e.v)).toEqual([1, 2]);
    expect(read<{ versions: { v: number }[] }>(join(c.ledgerDir, 'c1.json')).versions.map(e => e.v)).toEqual([1, 2]);
  });

  it('账本里已有同一赛果：重新生成同一个版本号（新机器、空的 public）', async () => {
    const c = await campaign();
    const r1 = await publish(c);
    const fresh = mkdtempSync(join(tmpdir(), 'pub2-'));
    const r = await publishCampaign(c.cfg as never, { publicDir: fresh, anchorsDir: c.anchors, ledgerDir: c.ledgerDir, ...OPTS, now: () => new Date('2030-01-01T00:00:00Z'), publisher: null });
    expect(r).toMatchObject({ v: 1, status: 'regenerated' });
    expect(r.board.snapshot).toMatchObject({ id: r1.board.snapshot.id, publishedAt: '2026-11-29T00:00:00.000Z', publisher: { commit: 'pub', dirty: false } });
    expect(readFileSync(join(fresh, 'campaigns', 'c1', 'v1', 'board.json'), 'utf8')).toBe(readFileSync(join(c.pub, 'v1', 'board.json'), 'utf8'));
    expect(read<{ versions: unknown[] }>(join(c.ledgerDir, 'c1.json')).versions).toHaveLength(1);
  });

  it('写到一半失败：旧版本与清单不变、不留临时目录', async () => {
    const c = await campaign();
    await publish(c);
    const versions = readFileSync(join(c.pub, 'versions.json'), 'utf8');
    const ledger = readFileSync(join(c.ledgerDir, 'c1.json'), 'utf8');
    rmSync(join(c.a1.sub, 'out', 'anim.json'));
    await expect(publish(c, { pricingSource: 'other' })).rejects.toThrow(/anim\.json/);
    expect(readdirSync(c.pub).sort()).toEqual(['v1', 'versions.json']);
    expect(readFileSync(join(c.pub, 'versions.json'), 'utf8')).toBe(versions);
    expect(readFileSync(join(c.ledgerDir, 'c1.json'), 'utf8')).toBe(ledger);
  });

  it('清掉 P2d-3 的旧布局；不动其他战役；清掉上次崩溃留下的临时目录', async () => {
    const c = await campaign();
    for (const f of ['fighters/x', 'own', 'generic', '.tmp-1-dead']) mkdirSync(join(c.pub, f), { recursive: true });
    writeFileSync(join(c.pub, 'board.json'), '{"version":1}');
    writeFileSync(join(c.pub, 'fighters.json'), '[]');
    mkdirSync(join(c.publicDir, 'campaigns', 'other'), { recursive: true });
    writeFileSync(join(c.publicDir, 'campaigns', 'index.json'), '["other"]');
    await publish(c);
    expect(readdirSync(c.pub).sort()).toEqual(['v1', 'versions.json']);
    expect(existsSync(join(c.publicDir, 'campaigns', 'other'))).toBe(true);
    expect(read<string[]>(join(c.publicDir, 'campaigns', 'index.json'))).toEqual(['c1', 'other']);
  });

  it('战役名以 .json 结尾：拒绝（会与 campaigns/index.json 冲突）', async () => {
    const c = await campaign();
    await expect(publishCampaign({ ...(c.cfg as object), name: 'index.json' } as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ledgerDir: c.ledgerDir, ...OPTS })).rejects.toThrow(/\.json/);
  });

  it('本机版本目录的赛果 id 与账本不一致：拒绝，不报"没有变化"', async () => {
    const c = await campaign();
    await publish(c);
    const f = join(c.pub, 'v1', 'board.json');
    const b = read<Board>(f);
    writeFileSync(f, JSON.stringify({ ...b, snapshot: { ...b.snapshot, id: 'c'.repeat(64) } }));
    await expect(publish(c)).rejects.toThrow(/v1.*不一致/);
  });

  it('账本与 versions.json 对同一版本号记了不同的赛果 id：拒绝', async () => {
    const c = await campaign();
    await publish(c);
    const f = join(c.pub, 'versions.json');
    writeFileSync(f, JSON.stringify(read<{ id: string }[]>(f).map(e => ({ ...e, id: 'f'.repeat(64) }))));
    await expect(publish(c)).rejects.toThrow(/v1.*不一致/);
  });

  it('账本漏记了已发布的版本（写账本前中断）：再发布时补上', async () => {
    const c = await campaign();
    const r1 = await publish(c);
    writeFileSync(join(c.ledgerDir, 'c1.json'), JSON.stringify({ name: 'c1', versions: [] }));
    const r = await publish(c);
    expect(r).toMatchObject({ v: 1, status: 'unchanged' });
    expect(read<{ versions: { v: number; id: string }[] }>(join(c.ledgerDir, 'c1.json')).versions.map(e => [e.v, e.id])).toEqual([[1, r1.board.snapshot.id]]);
  });

  it('版本目录已改名但清单与账本都没写成：复用这个版本号，不跳号', async () => {
    const c = await campaign();
    const r1 = await publish(c);
    rmSync(join(c.pub, 'versions.json'));
    rmSync(join(c.ledgerDir, 'c1.json'));
    const r = await publish(c);
    expect(r).toMatchObject({ v: 1, status: 'unchanged' });
    expect(readdirSync(c.pub).sort()).toEqual(['v1', 'versions.json']);
    expect(read<{ v: number; id: string }[]>(join(c.pub, 'versions.json')).map(e => [e.v, e.id])).toEqual([[1, r1.board.snapshot.id]]);
    expect(read<{ versions: { v: number }[] }>(join(c.ledgerDir, 'c1.json')).versions.map(e => e.v)).toEqual([1]);
  });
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
});

const tagPractice = (root: string, practice: object | null) => {
  for (const f of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!f.isFile() || f.name !== 'attempt.json') continue;
    const p = join(f.parentPath, f.name);
    const a = JSON.parse(readFileSync(p, 'utf8'));
    if (practice) a.practice = practice; else delete a.practice;
    writeFileSync(p, JSON.stringify(a, null, 2));
  }
};
const poolRoot = () => mkdtempSync(join(tmpdir(), 'pr-'));

describe('练习池记录', () => {
  it('没配池：快照和账本都没有 practice 键，赛果 id 与重算一致', async () => {
    const c = await campaign();
    const b = await boardOf(c);
    expect('practice' in b.snapshot).toBe(false);
    expect('practice' in read<{ versions: object[] }>(join(c.ledgerDir, 'c1.json')).versions[0]!).toBe(false);
    expect(resultId(b)).toBe(b.snapshot.id);
  });
  it('配了池：快照和账本记 {id, hash, kind, entries}；赛果 id 因此不同于没配池的同一份赛果', async () => {
    const plain = await boardOf(await campaign());
    const c = await campaign();
    Object.assign(c.cfg, { practice: 'fp1' });
    const pool = writePoolFor(poolRoot(), 'fp1', 'fighter');
    tagPractice(c.root, { id: 'fp1', hash: pool.hash, kind: 'fighter' });
    const b = await boardOf(c, { practiceRoot: pool.root });
    expect(b.snapshot.practice).toEqual({ id: 'fp1', hash: pool.hash, kind: 'fighter', entries: 3 });
    expect(b.snapshot.id).not.toBe(plain.snapshot.id);
    expect(resultId(b)).toBe(b.snapshot.id);
    expect(read<{ versions: { practice?: unknown }[] }>(join(c.ledgerDir, 'c1.json')).versions[0]!.practice).toEqual(b.snapshot.practice);
  });
  it('各次尝试的池不一致（有的有有的没有）：拒绝发布', async () => {
    const c = await campaign();
    Object.assign(c.cfg, { practice: 'fp1' });
    const pool = writePoolFor(poolRoot(), 'fp1', 'fighter');
    tagPractice(c.root, { id: 'fp1', hash: pool.hash, kind: 'fighter' });
    const first = readdirSync(c.root, { recursive: true, withFileTypes: true }).find(f => f.isFile() && f.name === 'attempt.json')!;
    const file = join(first.parentPath, first.name);
    const a = JSON.parse(readFileSync(file, 'utf8'));
    delete a.practice;
    writeFileSync(file, JSON.stringify(a));
    await expect(publish(c, { practiceRoot: pool.root })).rejects.toThrow(/练习池.*不一致/);
  });
  it('战役配置写了池但尝试记录里没有：拒绝发布', async () => {
    const c = await campaign();
    Object.assign(c.cfg, { practice: 'fp1' });
    await expect(publish(c, { practiceRoot: poolRoot() })).rejects.toThrow(/尝试记录里没有池信息/);
  });
  it('记录的池哈希与磁盘上的池对不上：拒绝发布', async () => {
    const c = await campaign();
    Object.assign(c.cfg, { practice: 'fp1' });
    const pool = writePoolFor(poolRoot(), 'fp1', 'fighter');
    tagPractice(c.root, { id: 'fp1', hash: 'f'.repeat(64), kind: 'fighter' });
    await expect(publish(c, { practiceRoot: pool.root })).rejects.toThrow(/哈希/);
  });
  it('池里的条目与某件参赛作品是同一件：拒绝发布，并说出是哪个条目', async () => {
    const c = await campaign();
    Object.assign(c.cfg, { practice: 'fp1' });
    const pool = writePoolFor(poolRoot(), 'fp1', 'fighter');
    const sub = join(c.root, 'old', 'a1', '.arena', 'submission', 'fox');
    cpSync(join(sub, 'out', 'frames.json'), join(pool.dir, 'practice-01', 'out', 'frames.json'));
    const hash = rewritePoolHash(pool.dir);
    expect(loadPool(pool.dir).hash).toBe(hash);
    tagPractice(c.root, { id: 'fp1', hash, kind: 'fighter' });
    await expect(publish(c, { practiceRoot: pool.root })).rejects.toThrow(/practice-01.*同一件作品/);
  });
});
