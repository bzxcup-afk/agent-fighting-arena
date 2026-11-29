import { beforeAll, describe, it, expect } from 'vitest';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { campaignDir } from '../src/campaign';
import { collectWorks, runTournament } from '../src/tournament';
import { modelScores, workScores } from '../src/score';
import { entryId, publishCampaign, resultId, type Board } from '../src/publish';
import { setup } from './fixtures';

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
  return { root, cfg, anchors, a1, publicDir, pub: join(publicDir, 'campaigns', 'c1') };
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
  // 合成循环赛串行跑，满负载时较慢：模板在这里一次建好，单个测试只做拷贝与发布
  beforeAll(async () => { await Promise.all([template([]), template(['own']), template(['own', 'generic'])]); }, 180_000);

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
    expect(read<Board>(join(c.pub, 'board.json')).version).toBe(2);
  });

  it('回放去掉本机路径：job 两边只留作品键（和 AI），board 与回放里都没有本机目录', async () => {
    const c = await campaign(['own', 'generic']);
    const board = await publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS });
    for (const mode of ['own', 'generic'] as const) {
      for (const f of readdirSync(join(c.pub, mode))) {
        const text = readFileSync(join(c.pub, mode, f), 'utf8');
        expect(text).not.toContain(jsonPath(tmpdir()));
        const rep = JSON.parse(text) as { job: { p1: Record<string, unknown> } };
        expect(Object.keys(rep.job.p1).sort()).toEqual(mode === 'own' ? ['key'] : ['brain', 'key']);
      }
    }
    expect(JSON.stringify(board)).not.toContain(jsonPath(tmpdir()));
  });

  it('溯源：规则、平衡版本、D、循环赛参数、引擎状态、作品的内容哈希与构建环境', async () => {
    const c = await campaign(['own', 'generic']);
    const board = await publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS });
    const t = board.snapshot.tournament;
    expect(t.own).toMatchObject({ rules: 'rules-0.3', balance: 'bal-0', delay: 10, startXs: [1500, 2500], repeats: 1, seed: 1, engine: null, matches: 12 });
    expect(t.own.replayDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(t.generic!.replayDigest).not.toBe(t.own.replayDigest);
    expect(board.snapshot).toMatchObject({ publishedAt: '2026-11-29T00:00:00.000Z', publisher: { commit: 'pub', dirty: false }, bootstrap: { iterations: 200, seed: 7 } });
    const a1 = board.works.find(w => w.key === 'A/t/a1')!;
    const m = board.matches.own.find(x => x.p1 === 'A/t/a1')!;
    const rep = read<{ record: { p1: { packHash: string; brainHash: string } } }>(join(c.pub, 'own', `${m.index}.json`));
    expect(a1.prov).toMatchObject({ packHash: rep.record.p1.packHash, brainHash: rep.record.p1.brainHash });
    // 合成夹具的 attempt.json 没有 builder / image 字段
    expect(a1.prov).toMatchObject({ hashVersion: 2, builder: null, image: null, imageId: null });
    expect(board.works.find(w => w.key === 'anchor/anc')!.prov.hashVersion).toBeNull();
  });

  it('summary.json 里有引擎状态时原样记进溯源', async () => {
    const c = await campaign();
    const f = join(campaignDir(c.cfg as never), 'tournament-own', 'summary.json');
    writeFileSync(f, JSON.stringify({ ...read<object>(f), engine: { commit: 'eng', dirty: true } }));
    const board = await publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS });
    expect(board.snapshot.tournament.own.engine).toEqual({ commit: 'eng', dirty: true });
  });

  it('回放里的内容哈希与当前作品不一致：拒绝发布', async () => {
    const c = await campaign();
    const f = replayFile(c, 'own', 3);
    const rep = read<{ record: { p1: { packHash: string } } }>(f);
    rep.record.p1.packHash = '0'.repeat(64);
    writeFileSync(f, JSON.stringify(rep));
    await expect(publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS })).rejects.toThrow(/帧表内容哈希.*不一致/);

    const d = await campaign(['own', 'generic']);
    const g = replayFile(d, 'generic', 0);
    const rg = read<{ record: { p2: { brainHash: string } } }>(g);
    rg.record.p2.brainHash = 'f'.repeat(64);
    writeFileSync(g, JSON.stringify(rg));
    await expect(publishCampaign(d.cfg as never, { publicDir: d.publicDir, anchorsDir: d.anchors, ...OPTS })).rejects.toThrow(/AI 哈希.*不一致/);
  });

  it('各场对局的规则 / 平衡版本 / D 不一致：拒绝发布', async () => {
    const c = await campaign();
    const f = replayFile(c, 'own', 5);
    const rep = read<{ record: { delay: number } }>(f);
    rep.record.delay = 8;
    writeFileSync(f, JSON.stringify(rep));
    await expect(publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS })).rejects.toThrow(/delay 不一致/);
  });

  it('赛果 id：与发布时间、发布者无关；对局结果一变就变', async () => {
    const c = await campaign();
    const a = await publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS });
    const b = await publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS, now: () => new Date('2030-01-01T00:00:00Z'), publisher: null });
    expect(a.snapshot.id).toMatch(/^[0-9a-f]{64}$/);
    expect(b.snapshot.id).toBe(a.snapshot.id);
    expect(resultId(a)).toBe(a.snapshot.id);
    const changed: Board = { ...a, matches: { ...a.matches, own: a.matches.own.map((m, i) => (i === 0 ? { ...m, frames: m.frames + 1 } : m)) } };
    expect(resultId(changed)).not.toBe(a.snapshot.id);
  });
});
