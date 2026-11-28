import { describe, it, expect } from 'vitest';
import { mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeTestPack } from '@arena/spec/testing';
import { planShots, renderPreview, type Shooter } from '../src/preview';
import { tmpWs, writeBuilt } from './fixtures';

const dist = () => { const d = mkdtempSync(join(tmpdir(), 'dist-')); writeFileSync(join(d, 'index.html'), '<html></html>'); return d; };
const fake: Shooter = async (_u, shots, out) => shots.map(s => { const p = join(out, s.name + '.png'); writeFileSync(p, 'png'); return p; });
const built = (ws: ReturnType<typeof tmpWs>['ws']) => { const d = writeBuilt(ws.fighterDir('aa')); writeFileSync(join(d, 'out', 'fighter.glb'), 'g'); writeFileSync(join(d, 'out', 'anim.json'), '{}'); return d; };

describe('arena_render_preview', () => {
  it('不给招式：三视图 + 每个招式的第一个生效帧', () => {
    const f = makeTestPack().frames;
    const s = planShots('aa', f);
    expect(s.slice(0, 3).map(x => x.name)).toEqual(['view-front', 'view-side', 'view-back']);
    expect(s.length).toBe(3 + Object.keys(f.moves).length);
    expect(s[3]!.query).toMatch(/hitbox=1/);
  });
  it('给了招式：该招式的关键帧', () => {
    const f = makeTestPack().frames;
    const s = planShots('aa', f, '5L');
    expect(s.every(x => x.name.startsWith('5L-f'))).toBe(true);
    expect(s.length).toBeGreaterThanOrEqual(3);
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
