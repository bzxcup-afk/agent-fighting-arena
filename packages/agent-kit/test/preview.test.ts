import { describe, it, expect } from 'vitest';
import { mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FxFile } from '@arena/spec';
import { makeTestPack } from '@arena/spec/testing';
import { planShots, renderPreview, sheetFrames, type SheetMaker, type Shooter } from '../src/preview';
import { tmpWs, writeBuilt } from './fixtures';

const dist = () => { const d = mkdtempSync(join(tmpdir(), 'dist-')); writeFileSync(join(d, 'index.html'), '<html></html>'); return d; };
const fake: Shooter = async (_u, shots, out) => shots.map(s => { const p = join(out, s.name + '.png'); writeFileSync(p, 'png'); return p; });
const fakeSheet: SheetMaker = async (imgs, labels, out) => { writeFileSync(out, JSON.stringify({ imgs: imgs.length, labels })); return out; };
const built = (ws: ReturnType<typeof tmpWs>['ws']) => { const d = writeBuilt(ws.fighterDir('aa')); writeFileSync(join(d, 'out', 'fighter.glb'), 'g'); writeFileSync(join(d, 'out', 'anim.json'), '{}'); return d; };

describe('arena_render_preview', () => {
  it('不给招式：三视图、上半身近景、每个招式的第一个生效帧', () => {
    const f = makeTestPack().frames;
    const s = planShots('aa', f);
    expect(s.slice(0, 4).map(x => x.name)).toEqual(['view-front', 'view-side', 'view-back', 'view-closeup']);
    expect(new URLSearchParams(s[3]!.query).get('view')).toBe('closeup');
    expect(s.length).toBe(4 + Object.keys(f.moves).length);
    expect(s[4]!.query).toMatch(/hitbox=1/);
  });
  it('给了招式：该招式的连拍帧，每帧带标签', () => {
    const f = makeTestPack().frames;
    const s = planShots('aa', f, '5L');
    expect(s.every(x => x.name.startsWith('5L-f'))).toBe(true);
    expect(s.length).toBe(sheetFrames(f.moves['5L']!).length);
    expect(s.every(x => !!x.label)).toBe(true);
  });
  it('连拍帧：起手 / 蓄力 / 首生效 / 最远 / 回收 / 收招，帧号递增不重复', () => {
    const b = { startup: 12, active: 3, recovery: 18, hit: [[{ x: 300, y: 1200, r: 80 }], [{ x: 520, y: 1200, r: 80 }], [{ x: 400, y: 1200, r: 80 }]], hurtExt: [], lEff: 600, windup: { angleDeg: 0, travel: 0 } };
    const s = sheetFrames(b as never);
    expect(s.map(x => x.frame)).toEqual([1, 4, 8, 12, 13, 14, 15, 24, 33]);
    expect(s.map(x => x.label)).toEqual(['起手', '蓄力', '蓄力', '前摇末', '首生效', '最远', '末生效', '回收', '收招']);
  });
  it('极短招式：帧号去重、不越界', () => {
    const b = { startup: 1, active: 1, recovery: 1, hit: [[{ x: 100, y: 1000, r: 50 }]], hurtExt: [], lEff: 200, windup: { angleDeg: 0, travel: 0 } };
    const s = sheetFrames(b as never);
    expect(s.map(x => x.frame)).toEqual([1, 2, 3]);
    expect(new Set(s.map(x => x.frame)).size).toBe(s.length);
    expect(s.map(x => x.label)).toEqual(['起手·蓄力·前摇末', '首生效·最远·末生效', '回收·收招']);
  });
  it('最远与首生效同帧：标签合并而不是丢掉', () => {
    const b = { startup: 12, active: 3, recovery: 18, hit: [[{ x: 600, y: 1200, r: 80 }], [{ x: 300, y: 1200, r: 80 }], [{ x: 300, y: 1200, r: 80 }]], hurtExt: [], lEff: 600, windup: { angleDeg: 0, travel: 0 } };
    const s = sheetFrames(b as never);
    expect(s.find(x => x.frame === 13)?.label).toBe('首生效·最远');
  });
  it('飞行道具招式：最远取生成帧', () => {
    const b = { startup: 10, active: 2, recovery: 20, hit: [[], []], hurtExt: [], lEff: 0, windup: { angleDeg: 0, travel: 0 }, spawn: { frame: 12, x: 0, y: 0 } };
    const s = sheetFrames(b as never);
    expect(s.find(x => x.label.includes('最远'))?.frame).toBe(12);
  });
  it('给了招式：一张拼图，扣 1 次预览', async () => {
    const { ws } = tmpWs();
    built(ws);
    const r = await renderPreview(ws, 'aa', { move: '5L', dist: dist(), shooter: fake, sheet: fakeSheet });
    expect(r.images.length).toBe(1);
    expect(r.images[0]).toMatch(/5L-sheet\.png$/);
    expect(r.remainingPreviews).toBe(39);
  });
  it('成功：扣 1 次预览，图片在 previews/001/ 下', async () => {
    const { ws } = tmpWs();
    built(ws);
    const r = await renderPreview(ws, 'aa', { dist: dist(), shooter: fake });
    expect(r.remainingPreviews).toBe(39);
    expect(r.images[0]).toContain(join('previews', '001'));
  });
  it('招式不存在 / 未构建 / 过期 / dist 不存在：都拒绝且不扣次数', async () => {
    const { ws } = tmpWs();
    const d = built(ws);
    await expect(renderPreview(ws, 'aa', { move: '6SP_x', dist: dist(), shooter: fake })).rejects.toMatchObject({ code: 'bad_input' });
    await expect(renderPreview(ws, 'aa', { dist: join(tmpdir(), 'no-dist-here'), shooter: fake })).rejects.toMatchObject({ code: 'env' });
    const t = new Date(Date.now() + 60_000); utimesSync(join(d, 'moves.json'), t, t);
    await expect(renderPreview(ws, 'aa', { dist: dist(), shooter: fake })).rejects.toMatchObject({ code: 'not_built' });
    expect(ws.state().used.preview).toBe(0);
  });
  it('截图器抛错：退回次数，抛 env', async () => {
    const { ws } = tmpWs();
    built(ws);
    await expect(renderPreview(ws, 'aa', { dist: dist(), shooter: async () => { throw new Error('chrome 没起来'); } })).rejects.toMatchObject({ code: 'env' });
    expect(ws.state().used.preview).toBe(0);
  });
});

describe('preview 光效与命中注入（Task 10）', () => {
  it('带 on: ["hit"] 电弧的招式，sheetFrames 多出「命中 +3」一格，查询串带 hitAt；无命中类效果不变', () => {
    const { frames } = makeTestPack();
    const fxWithHit: FxFile = {
      specVersion: '0.3',
      moves: {
        '5H': {
          arc: { from: 'hand_R_tip', to: 'opponent', on: ['hit'], color: '#9fd8ff', width: 30, jitter: 0.3, branches: 1 },
        },
        '5L': {
          emitters: [{ bone: 'hand_R_tip', on: ['active'], colors: ['#ffffff', '#ff8800'], count: 20, lifetime: 10, speed: 500, size: 40, shape: 'point' }],
        },
      },
    };

    const hitMove = frames.moves['5H']!;
    const expectedHitAt = hitMove.startup + 1;
    const expectedPlus3 = Math.min(expectedHitAt + 3, hitMove.startup + hitMove.active + hitMove.recovery);

    const sfWithHit = sheetFrames(hitMove, fxWithHit.moves['5H']);
    const sfPlain = sheetFrames(hitMove);
    expect(sfWithHit.some(x => x.frame === expectedPlus3 && x.label.includes('命中 +3'))).toBe(true);
    expect(sfPlain.some(x => x.label.includes('命中 +3'))).toBe(false);

    const shotsHit = planShots('aa', frames, '5H', fxWithHit);
    expect(shotsHit.every(s => new URLSearchParams(s.query).get('hitAt') === String(expectedHitAt))).toBe(true);

    // 没有命中类效果的招式输出与不传 fx 时完全相同
    expect(planShots('aa', frames, '5L', fxWithHit)).toEqual(planShots('aa', frames, '5L'));
    expect(sheetFrames(frames.moves['5L']!, fxWithHit.moves['5L'])).toEqual(sheetFrames(frames.moves['5L']!));
  });

  it('飞行道具招式不追加「命中 +3」也不带 hitAt（预览不模拟道具飞到对手身上）', () => {
    const { frames } = makeTestPack();
    const shot = { ...frames.moves['5H']!, spawn: { frame: 12, x: 300, y: 1000 } };
    const fx: FxFile['moves'][keyof FxFile['moves']] = {
      light: { bone: 'hand_R_tip', on: ['hit'], color: '#ff7a2a', intensity: 1, range: 1200, flicker: 'burst' },
    };
    expect(sheetFrames(shot, fx).some(x => x.label.includes('命中 +3'))).toBe(false);
    const withShot = { ...frames, moves: { ...frames.moves, '5H': shot } };
    expect(planShots('aa', withShot, '5H', { specVersion: '0.3', moves: { '5H': fx } }).some(s => s.query.includes('hitAt'))).toBe(false);
  });
});
