import { appendFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { BlenderSession } from './blender-session';
import { KitError } from './errors';
import type { Workspace } from './workspace';

export interface BlenderCtx { ws: Workspace; session: () => BlenderSession }
export const VIEWS = ['front', 'side', 'back', 'three_quarter'] as const;
type View = (typeof VIEWS)[number];
const viewSeq = new Map<string, number>();

function record(ws: Workspace, e: Record<string, unknown>): void {
  appendFileSync(join(ws.root, '.arena', 'blender.jsonl'), JSON.stringify({ t: Date.now(), ...e }) + '\n');
}

function wallClock(ws: Workspace): string | null {
  return ws.status().remainingMs <= 0 ? '已超过墙钟时间' : null;
}

export async function blenderExec(c: BlenderCtx, a: { code: string; reset?: boolean; load?: string }) {
  const entry = { code: a.code, reset: !!a.reset, load: a.load ?? null };
  const late = wallClock(c.ws);
  if (late) { record(c.ws, { ...entry, ok: false, error: late }); throw new KitError('quota', late); }
  const loadDir = a.load !== undefined ? c.ws.fighterDir(a.load, { mustExist: true }) : null;
  const s = c.session();
  let restarted = false;
  if (loadDir) {
    const r = await s.request('load', { dir: loadDir });
    restarted ||= r.restarted;
    if (!r.ok) {
      record(c.ws, { ...entry, ok: false, error: r.error, stdout: r.stdout, restarted });
      return { ok: false, stdout: r.stdout, error: `执行 build.py 出错：${r.error}`, restarted };
    }
  } else if (a.reset) {
    restarted ||= (await s.request('reset', {})).restarted;
  }
  const r = await s.request('exec', { code: a.code });
  restarted ||= r.restarted;
  record(c.ws, { ...entry, ok: r.ok, error: r.error, stdout: r.stdout, restarted });
  return { ok: r.ok, stdout: r.stdout, error: r.error, restarted };
}

export async function blenderView(c: BlenderCtx, a: { view?: View; action?: string; frame?: number }) {
  const view = a.view ?? 'three_quarter';
  if (!VIEWS.includes(view)) throw new KitError('bad_input', `机位只能是：${VIEWS.join('、')}`);
  const late = wallClock(c.ws);
  if (late) throw new KitError('quota', late);
  const dir = join(c.ws.root, 'views');
  mkdirSync(dir, { recursive: true });
  const maxDisk = existsSync(dir) ? readdirSync(dir).reduce((m, f) => Math.max(m, Number(/^view-(\d+)-/.exec(f)?.[1] ?? 0)), 0) : 0;
  const n = Math.max(maxDisk, viewSeq.get(dir) ?? 0) + 1;
  viewSeq.set(dir, n);
  const path = join(dir, `view-${String(n).padStart(3, '0')}-${view}.png`);
  const r = await c.session().request('render', { path, view, action: a.action ?? null, frame: a.frame ?? 1, size: 640 });
  return { ok: r.ok, error: r.error, images: r.ok ? [path] : [], restarted: r.restarted };
}
