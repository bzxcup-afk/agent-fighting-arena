import { beforeAll, describe, it, expect } from 'vitest';
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { campaignDir } from '../src/campaign';
import { collectWorks, runTournament } from '../src/tournament';
import { modelScores, workScores } from '../src/score';
import { entryId, publishCampaign, type Board } from '../src/publish';
import { setup } from './fixtures';

const OPTS = { iterations: 200, seed: 7 };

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
    expect(read<Board>(join(c.pub, 'board.json')).version).toBe(1);
  });
});
