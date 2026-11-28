import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { BakedMove, FramesFile, MovesFile } from '@arena/spec';
import { chromium } from 'playwright-core';
import { isFresh } from './check';
import { KitError } from './errors';
import { DIST_DIR, stageFighter, startPreviewServer } from './preview-server';
import type { Workspace } from './workspace';

export interface ShotSpec { name: string; query: string }
export type Shooter = (url: string, shots: ShotSpec[], outDir: string) => Promise<string[]>;

export const chromeShooter: Shooter = async (url, shots, outDir) => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 640 } });
    const out: string[] = [];
    for (const s of shots) {
      await page.goto(`${url}/?${s.query}`);
      await page.waitForFunction(() => document.body.dataset.ready === '1' || !!document.body.dataset.error, null, { timeout: 30_000 });
      const err = await page.evaluate(() => document.body.dataset.error);
      if (err) throw new Error(`预览页出错（${s.name}）：${err}`);
      const p = join(outDir, `${s.name}.png`);
      await page.screenshot({ path: p });
      out.push(p);
    }
    return out;
  } finally {
    await browser.close();
  }
};

function keyFrames(b: BakedMove): number[] {
  const total = b.startup + b.active + b.recovery;
  const ks = [b.startup, b.startup + 1, b.startup + b.active, b.startup + b.active + Math.ceil(b.recovery / 2)];
  return [...new Set(ks.map(k => Math.min(Math.max(k, 1), total)))];
}

export function planShots(id: string, frames: FramesFile, move?: string): ShotSpec[] {
  const pid = encodeURIComponent(id);
  const moves = frames.moves as Record<string, BakedMove | undefined>;
  if (move !== undefined) {
    const b = moves[move];
    if (!b) throw new KitError('bad_input', `角色 ${id} 没有招式 ${move}`);
    return keyFrames(b).map(mf => ({
      name: `${move}-f${mf}`,
      query: `mode=preview&p1=${pid}&move=${encodeURIComponent(move)}&frame=${mf}&hitbox=1`,
    }));
  }
  const shots: ShotSpec[] = (['front', 'side', 'back'] as const).map(v => ({
    name: `view-${v}`,
    query: `mode=preview&p1=${pid}&view=${v}`,
  }));
  for (const [slot, b] of Object.entries(moves)) {
    if (!b) continue;
    const mf = Math.min(b.startup + 1, b.startup + b.active + b.recovery);
    shots.push({
      name: `${slot}-f${mf}`,
      query: `mode=preview&p1=${pid}&move=${encodeURIComponent(slot)}&frame=${mf}&hitbox=1`,
    });
  }
  return shots;
}

export async function renderPreview(
  ws: Workspace,
  id: string,
  o: { move?: string; dist?: string; shooter?: Shooter } = {},
): Promise<{ images: string[]; remainingPreviews: number }> {
  const dir = ws.fighterDir(id, { mustExist: true });
  if (o.move !== undefined) {
    const movesFile = join(dir, 'moves.json');
    if (!existsSync(movesFile)) throw new KitError('not_built', `角色 ${id} 缺少 moves.json`);
    const moves = JSON.parse(readFileSync(movesFile, 'utf8')) as MovesFile;
    if (!(o.move in (moves.moves ?? {}))) {
      throw new KitError('bad_input', `角色 ${id} 没有招式 ${o.move}`);
    }
  }
  if (!isFresh(dir)) throw new KitError('not_built', `角色 ${id} 尚未构建或产物已过期：先运行 arena_build`);
  const dist = o.dist ?? DIST_DIR;
  if (!existsSync(join(dist, 'index.html'))) {
    throw new KitError('env', `找不到前端构建产物 ${join(dist, 'index.html')}：先运行 pnpm --filter @arena/app build`);
  }

  const frames = JSON.parse(readFileSync(join(dir, 'out', 'frames.json'), 'utf8')) as FramesFile;
  const shots = planShots(id, frames, o.move);

  ws.charge('preview', 1);
  let outDir: string | null = null;
  let stage: string | null = null;
  let srv: { url: string; close(): Promise<void> } | null = null;
  try {
    stage = stageFighter(dir, id);
    srv = await startPreviewServer({ dist, stage });
    const previewsDir = join(ws.root, 'previews');
    mkdirSync(previewsDir, { recursive: true });
    const n = readdirSync(previewsDir).reduce((m, f) => Math.max(m, /^\d+$/.test(f) ? Number(f) : 0), 0) + 1;
    outDir = join(previewsDir, String(n).padStart(3, '0'));
    mkdirSync(outDir, { recursive: true });
    const images = await (o.shooter ?? chromeShooter)(srv.url, shots, outDir);
    return { images, remainingPreviews: ws.status().remaining.preview };
  } catch (e) {
    if (outDir) rmSync(outDir, { recursive: true, force: true });
    ws.refund('preview', 1);
    throw e instanceof KitError ? e : new KitError('env', (e as Error).message);
  } finally {
    if (srv) await srv.close();
    else if (stage) rmSync(stage, { recursive: true, force: true });
  }
}
