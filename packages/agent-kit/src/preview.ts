import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fxFileSchema, type BakedMove, type FramesFile, type FxFile, type MovesFile, type Slot } from '@arena/spec';
import { chromium } from 'playwright-core';
import { isFresh } from './check';
import { KitError } from './errors';
import { DIST_DIR, stageFighter, startPreviewServer } from './preview-server';
import type { Workspace } from './workspace';

export interface ShotSpec { name: string; query: string; label?: string }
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

/**
 * 招式是否配置了会在命中时触发的特效（hit 触发器或 flash 曲线）。
 * 飞行道具招式（b.spawn 存在）不做假命中：预览不模拟道具飞到对手身上，假命中只会打在出手的手上。
 */
export function hasHitFx(moveFx?: FxFile['moves'][Slot], b?: BakedMove): boolean {
  if (!moveFx || b?.spawn) return false;
  if (moveFx.emitters?.some(e => e.on.includes('hit'))) return true;
  if (moveFx.arc?.on.includes('hit')) return true;
  if (moveFx.light?.on.includes('hit')) return true;
  if (moveFx.emissive?.curve === 'flash' || moveFx.emissive?.on.includes('hit')) return true;
  return false;
}

/** 连拍帧：起手 / 两张蓄力 / 前摇末 / 首生效 / 最远 / 末生效 / 回收 / 收招（有命中光效时追加 命中 +3）；同帧的标签合并，按帧号排 */
export function sheetFrames(b: BakedMove, moveFx?: FxFile['moves'][Slot]): { frame: number; label: string }[] {
  const s = b.startup, a = b.active, total = b.startup + b.active + b.recovery;
  let peak = b.spawn?.frame ?? s + 1;
  let far = -Infinity;
  b.hit.forEach((cs, k) => cs.forEach(c => { if (c.x + c.r > far) { far = c.x + c.r; peak = s + 1 + k; } }));
  const want: [number, string][] = [
    [1, '起手'], [Math.ceil(s / 3), '蓄力'], [Math.ceil((2 * s) / 3), '蓄力'], [s, '前摇末'],
    [s + 1, '首生效'], [peak, '最远'], [s + a, '末生效'], [s + a + Math.ceil(b.recovery / 2), '回收'], [total, '收招'],
  ];
  if (hasHitFx(moveFx, b)) want.push([s + 4, '命中 +3']);
  const byFrame = new Map<number, string[]>();
  for (const [f0, label] of want) {
    const f = Math.min(Math.max(f0, 1), total);
    const ls = byFrame.get(f) ?? [];
    if (!ls.includes(label)) ls.push(label);
    byFrame.set(f, ls);
  }
  return [...byFrame].map(([frame, ls]) => ({ frame, label: ls.join('·') })).sort((x, y) => x.frame - y.frame);
}

export type SheetMaker = (images: string[], labels: string[], outPath: string) => Promise<string>;

/** 用无头 Chrome 把截图排成 3 列拼图，每格左上角写标签 */
export const chromeSheet: SheetMaker = async (images, labels, outPath) => {
  const cells = images.map((p, i) => `<figure><img src="data:image/png;base64,${readFileSync(p).toString('base64')}"><figcaption>${labels[i] ?? ''}</figcaption></figure>`).join('');
  const html = `<html><body style="margin:0;background:#111"><div style="display:grid;grid-template-columns:repeat(3,320px);gap:2px">${cells}</div>
<style>figure{margin:0;position:relative}img{width:320px;height:320px;display:block}figcaption{position:absolute;left:6px;top:4px;font:14px sans-serif;color:#fff;background:#0009;padding:1px 5px}</style></body></html>`;
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 964, height: 200 } });
    await page.setContent(html);
    await page.screenshot({ path: outPath, fullPage: true });
    return outPath;
  } finally {
    await browser.close();
  }
};

export function planShots(id: string, frames: FramesFile, move?: string, fx?: FxFile | null): ShotSpec[] {
  const pid = encodeURIComponent(id);
  const moves = frames.moves as Record<string, BakedMove | undefined>;
  if (move !== undefined) {
    const b = moves[move];
    if (!b) throw new KitError('bad_input', `角色 ${id} 没有招式 ${move}`);
    const mFx = fx?.moves[move as Slot];
    const hitParam = hasHitFx(mFx, b) ? `&hitAt=${Math.min(b.startup + 1, b.startup + b.active + b.recovery)}` : '';
    return sheetFrames(b, mFx).map(({ frame, label }) => ({
      name: `${move}-f${frame}`,
      label: `${label} f${frame}`,
      query: `mode=preview&p1=${pid}&move=${encodeURIComponent(move)}&frame=${frame}&hitbox=1${hitParam}`,
    }));
  }
  const shots: ShotSpec[] = (['front', 'side', 'back', 'closeup'] as const).map(v => ({
    name: `view-${v}`,
    query: `mode=preview&p1=${pid}&view=${v}`,
  }));
  for (const [slot, b] of Object.entries(moves)) {
    if (!b) continue;
    const total = b.startup + b.active + b.recovery;
    const mf = Math.min(b.startup + 1, total);
    const hitParam = hasHitFx(fx?.moves[slot as Slot], b) ? `&hitAt=${mf}` : '';
    shots.push({
      name: `${slot}-f${mf}`,
      query: `mode=preview&p1=${pid}&move=${encodeURIComponent(slot)}&frame=${mf}&hitbox=1${hitParam}`,
    });
  }
  return shots;
}

export async function renderPreview(
  ws: Workspace,
  id: string,
  o: { move?: string; dist?: string; shooter?: Shooter; sheet?: SheetMaker; fx?: FxFile } = {},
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
  let fx: FxFile | null = o.fx ?? null;
  const fxPath = join(dir, 'fx.json');
  if (!o.fx && existsSync(fxPath)) {
    try {
      const parsedFx = fxFileSchema.safeParse(JSON.parse(readFileSync(fxPath, 'utf8')));
      if (parsedFx.success) fx = parsedFx.data;
    } catch { /* fx.json 损坏时忽略光效预览信息 */ }
  }
  const shots = planShots(id, frames, o.move, fx);

  ws.charge('preview', 1);
  let outDir: string | null = null;
  let stage: string | null = null;
  let srv: { url: string; close(): Promise<void> } | null = null;
  try {
    stage = stageFighter(dir, id, o.fx);
    srv = await startPreviewServer({ dist, stage });
    const previewsDir = join(ws.root, 'previews');
    mkdirSync(previewsDir, { recursive: true });
    const n = readdirSync(previewsDir).reduce((m, f) => Math.max(m, /^\d+$/.test(f) ? Number(f) : 0), 0) + 1;
    outDir = join(previewsDir, String(n).padStart(3, '0'));
    mkdirSync(outDir, { recursive: true });
    const shot = await (o.shooter ?? chromeShooter)(srv.url, shots, outDir);
    const images = o.move === undefined
      ? shot
      : [await (o.sheet ?? chromeSheet)(shot, shots.map(s => s.label ?? s.name), join(outDir, `${o.move}-sheet.png`))];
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
