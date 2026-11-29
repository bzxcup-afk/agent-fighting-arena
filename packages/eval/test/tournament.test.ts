import { describe, it, expect } from 'vitest';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { collectWorks, runTournament } from '../src/tournament';
import { FILES, setup } from './fixtures';

describe('循环赛', () => {
  it('角色 id 相同的两个作品各有独立的键；未报名的不收；锚点在场', async () => {
    const { cfg, anchors } = setup();
    const works = await collectWorks(cfg as never, { anchorsDir: anchors });
    expect(works.map(w => w.key).sort()).toEqual(['A/t/a1', 'B/t/a1', 'anchor/anc']);
    expect(works.filter(w => w.fighterId === 'fox')).toHaveLength(2);
  });
  it('与锚点哈希相同的参赛作品：去掉那个锚点', async () => {
    const { cfg, anchors, a1 } = setup();
    for (const f of [...FILES, 'out/frames.json']) copyFileSync(join(a1.sub, f), join(anchors, 'anc', f));
    writeFileSync(join(anchors, 'anchors.json'), JSON.stringify([{ id: 'anc', source: 't', model: 'm', host: 'h', hash: a1.hash }]));
    const works = await collectWorks(cfg as never, { anchorsDir: anchors });
    expect(works.map(w => w.key).sort()).toEqual(['A/t/a1', 'B/t/a1']);
  });
  it('报名目录被改动（哈希对不上）：拒绝', async () => {
    const { cfg, anchors, a1 } = setup();
    writeFileSync(join(a1.sub, 'build.py'), '# tampered\n');
    await expect(collectWorks(cfg as never, { anchorsDir: anchors })).rejects.toThrow(/哈希/);
  });
  it('对局数正确、选手用键、没有自己打自己；generic 模式统一用通用 AI', async () => {
    const { cfg, anchors, root } = setup();
    const works = await collectWorks(cfg as never, { anchorsDir: anchors });
    const own = await runTournament(works, { mode: 'own', repeats: 1, startXs: [1500, 2500], seed: 1, workers: 0, outDir: join(root, 'own') });
    expect(own.results).toHaveLength(3 * 2 * 2);
    const keys = new Set(works.map(w => w.key));
    expect(own.results.every(r => r.p1 !== r.p2 && keys.has(r.p1) && keys.has(r.p2) && r.error === null)).toBe(true);
    expect(own.entrants.every(e => e.brain === undefined)).toBe(true);
    const gen = await runTournament(works, { mode: 'generic', repeats: 1, startXs: [1500], seed: 1, workers: 0, outDir: join(root, 'gen') });
    expect(gen.results).toHaveLength(3 * 2);
    expect(gen.entrants.every(e => e.brain === 'generic:balanced')).toBe(true);
  }, 300_000);
  it('STOP-B：有出错场次就抛错，但先把结果写进 summary.json', async () => {
    const { cfg, anchors, root } = setup();
    const works = await collectWorks(cfg as never, { anchorsDir: anchors });
    const broken = { ...works[0]!, key: 'broken', dir: join(root, 'nope') };
    const outDir = join(root, 'bad');
    await expect(runTournament([works[0]!, broken], { mode: 'own', repeats: 1, startXs: [1500], seed: 1, workers: 0, outDir })).rejects.toThrow(/STOP-B/);
    expect(JSON.parse(readFileSync(join(outDir, 'summary.json'), 'utf8')).results).toHaveLength(2);
  });
  it('summary.json 记下跑循环赛时的引擎状态；不给时为 null', async () => {
    const { cfg, anchors, root } = setup();
    const works = (await collectWorks(cfg as never, { anchorsDir: anchors })).slice(0, 2);
    await runTournament(works, { mode: 'own', repeats: 1, startXs: [1500], seed: 1, workers: 0, outDir: join(root, 'e1'), engine: { commit: 'abc', dirty: true } });
    expect(JSON.parse(readFileSync(join(root, 'e1', 'summary.json'), 'utf8')).engine).toEqual({ commit: 'abc', dirty: true });
    await runTournament(works, { mode: 'own', repeats: 1, startXs: [1500], seed: 1, workers: 0, outDir: join(root, 'e2') });
    expect(JSON.parse(readFileSync(join(root, 'e2', 'summary.json'), 'utf8')).engine).toBeNull();
  }, 120_000);
});
