import { describe, it, expect, beforeAll } from 'vitest';
import { cpSync, existsSync, mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve, sep } from 'node:path';
import { buildFighter } from '@arena/bake';
import { renderPreview, DIST_DIR } from '../../src';
import { initWorkspace } from '../../src/workspace';

const REPO = resolve(import.meta.dirname, '../../../..');

describe.skipIf(!existsSync(join(DIST_DIR, 'index.html')))('arena_render_preview（真实 Chrome）', () => {
  const ws = initWorkspace(join(mkdtempSync(join(tmpdir(), 'prev-')), 'ws'));
  beforeAll(async () => {
    const dst = join(ws.root, 'fighters', 'crane');
    const src = join(REPO, 'fighters/paper-crane');
    cpSync(src, dst, { recursive: true, filter: f => relative(src, f).split(sep)[0] !== 'out' });
    expect((await buildFighter(dst)).ok).toBe(true);
  }, 600_000);
  it('三视图、上半身近景和招式帧都能截图', async () => {
    const all = await renderPreview(ws, 'crane', {});
    expect(all.images.slice(0, 4).map(p => basename(p))).toEqual([
      'view-front.png', 'view-side.png', 'view-back.png', 'view-closeup.png',
    ]);
    expect(all.images.length).toBeGreaterThanOrEqual(4 + 7);
    for (const p of all.images) expect(statSync(p).size, p).toBeGreaterThan(5000);
    const mv = await renderPreview(ws, 'crane', { move: '5H' });
    expect(mv.images).toHaveLength(1);
    expect(mv.images[0]).toMatch(/5H-sheet\.png$/);
    expect(statSync(mv.images[0]!).size).toBeGreaterThan(5000);
  }, 600_000);
});
