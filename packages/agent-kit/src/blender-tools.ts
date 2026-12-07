import { appendFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { BlenderSession } from './blender-session';
import { KitError } from './errors';
import type { Workspace } from './workspace';

export interface BlenderCtx { ws: Workspace; session: () => BlenderSession; container?: boolean }
export const VIEWS = ['front', 'side', 'back', 'three_quarter'] as const;
type View = (typeof VIEWS)[number];
const viewSeq = new Map<string, number>();

export const RESTART_NOTE = '会话已重启，之前的状态（包括 load 的角色和定义过的变量）已清空';

function record(ws: Workspace, e: Record<string, unknown>): void {
  appendFileSync(join(ws.root, '.arena', 'blender.jsonl'), JSON.stringify({ t: Date.now(), ...e }) + '\n');
}

function wallClock(ws: Workspace): string | null {
  return ws.status().remainingMs <= 0 ? '已超过墙钟时间' : null;
}

/** 每个工作区一把锁：load / reset 与随后的代码必须连续执行，不能被并行的调用插进来 */
const locks = new Map<string, Promise<unknown>>();
function exclusive<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  locks.set(key, next.catch(() => undefined));
  return next;
}

type ExecResult = { ok: boolean; stdout: string; error: string | null; restarted: boolean; note?: string };

export function blenderExec(c: BlenderCtx, a: { code: string; reset?: boolean; load?: string }): Promise<ExecResult> {
  const entry = { code: a.code, reset: !!a.reset, load: a.load ?? null };
  // 先留档再做任何检查：被拒绝的、执行中服务崩溃的调用，代码也都在记录里（spec §8.5）
  record(c.ws, { phase: 'start', ...entry });
  const end = (e: Record<string, unknown>) => record(c.ws, { phase: 'end', ...entry, ...e });
  return exclusive(c.ws.root, async () => {
    let restarted = false;
    const done = (r: Omit<ExecResult, 'restarted' | 'note'>): ExecResult => {
      end({ ok: r.ok, error: r.error, stdout: r.stdout, restarted });
      return { ...r, restarted, ...(restarted ? { note: RESTART_NOTE } : {}) };
    };
    try {
      const late = wallClock(c.ws);
      if (late) throw new KitError('quota', late);
      const loadDir = a.load !== undefined ? c.ws.fighterDir(a.load, { mustExist: true }) : null;
      const s = c.session();
      if (loadDir) {
        const r = await s.request('load', { dir: c.container ? `/ws/fighters/${a.load}` : loadDir });
        restarted ||= r.restarted;
        if (!r.ok) return done({ ok: false, stdout: r.stdout, error: `执行 build.py 出错：${r.error}` });
      } else if (a.reset) {
        const r = await s.request('reset', {});
        restarted ||= r.restarted;
        if (!r.ok) return done({ ok: false, stdout: r.stdout, error: `清空会话出错：${r.error}` });
      }
      const r = await s.request('exec', { code: a.code });
      restarted ||= r.restarted;
      return done({ ok: r.ok, stdout: r.stdout, error: r.error });
    } catch (e) {
      end({ ok: false, error: (e as Error).message, restarted });
      throw e;
    }
  });
}

export async function blenderView(c: BlenderCtx, a: { view?: View; action?: string; frame?: number; target?: string; distance?: number }) {
  const view = a.view ?? 'three_quarter';
  if (!VIEWS.includes(view)) throw new KitError('bad_input', `机位只能是：${VIEWS.join('、')}`);
  const target = a.target ?? null;
  const distance = (target === null ? undefined : a.distance) ?? 0.8;
  if (target !== null && !(distance >= 0.3 && distance <= 3)) throw new KitError('bad_input', 'distance 要在 0.3–3 米之间');
  const late = wallClock(c.ws);
  if (late) throw new KitError('quota', late);
  const dir = join(c.ws.root, 'views');
  mkdirSync(dir, { recursive: true });
  const maxDisk = existsSync(dir) ? readdirSync(dir).reduce((m, f) => Math.max(m, Number(/^view-(\d+)-/.exec(f)?.[1] ?? 0)), 0) : 0;
  const n = Math.max(maxDisk, viewSeq.get(dir) ?? 0) + 1;
  viewSeq.set(dir, n);
  const path = join(dir, `view-${String(n).padStart(3, '0')}-${view}.png`);
  const rpcPath = c.container ? `/ws/views/view-${String(n).padStart(3, '0')}-${view}.png` : path;
  return exclusive(c.ws.root, async () => {
    const r = await c.session().request('render', { path: rpcPath, view, action: a.action ?? null, frame: a.frame ?? 1, size: 640, target, distance });
    return { ok: r.ok, error: r.error, images: r.ok ? [path] : [], restarted: r.restarted, ...(r.restarted ? { note: RESTART_NOTE } : {}) };
  });
}
