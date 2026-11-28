import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { findBlender, formatExit, KIT_DIR } from '@arena/bake/blender';

export interface SpawnSpec { command: string; args: string[] }
export interface RpcResult { ok: boolean; stdout: string; error: string | null; data?: Record<string, unknown> }
type Op = 'exec' | 'reset' | 'load' | 'render';

export const SERVER_PY = resolve(import.meta.dirname, '../blender/session_server.py');

export function blenderSpawn(): SpawnSpec | null {
  const bin = findBlender();
  return bin ? { command: bin, args: ['-b', '--factory-startup', '--python', SERVER_PY, '--', KIT_DIR] } : null;
}

const PREFIX = 'ARENA_RPC ';

export class BlenderSession {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready: Promise<void> | null = null;
  private pending = new Map<number, (r: RpcResult) => void>();
  private nextId = 1;
  private queue: Promise<unknown> = Promise.resolve();
  private everStarted = false;
  private lastExit = '';

  constructor(private readonly spec: SpawnSpec, private readonly o: { timeoutMs?: number; startTimeoutMs?: number } = {}) {}

  get alive(): boolean { return this.proc !== null; }

  private start(): Promise<void> {
    const p = spawn(this.spec.command, this.spec.args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.proc = p;
    this.everStarted = true;
    let stderrTail = '';
    p.stderr.on('data', d => { stderrTail = (stderrTail + d).slice(-4000); });
    const ready = new Promise<void>((ok, fail) => {
      const t = setTimeout(() => { this.kill(); fail(new Error('Blender 会话启动超时')); }, this.o.startTimeoutMs ?? 120_000);
      createInterface({ input: p.stdout }).on('line', line => {
        if (this.proc !== p || !line.startsWith(PREFIX)) return; // 忽略已替换进程或 Blender 的杂项输出
        const msg = JSON.parse(line.slice(PREFIX.length)) as RpcResult & { id: number; ready?: boolean };
        if (msg.id === 0) { clearTimeout(t); return msg.ok ? ok() : fail(new Error(msg.error ?? 'Blender 会话启动失败')); }
        this.pending.get(msg.id)?.({ ok: msg.ok, stdout: msg.stdout ?? '', error: msg.error ?? null, ...(msg.data ? { data: msg.data } : {}) });
        this.pending.delete(msg.id);
      });
      p.on('exit', (code, sig) => {
        clearTimeout(t);
        const msg = `Blender 会话进程退出（退出码 ${code === null ? '—' : formatExit(code)}${sig ? `，信号 ${sig}` : ''}）${stderrTail ? '：' + stderrTail.slice(-500) : ''}`;
        if (this.proc === p) {
          this.lastExit = msg;
          this.proc = null;
          this.ready = null;
          for (const [, done] of this.pending) done({ ok: false, stdout: '', error: msg });
          this.pending.clear();
        }
        fail(new Error(msg));
      });
    });
    ready.catch(() => undefined);
    return ready;
  }

  private kill(): void { this.proc?.kill(); this.proc = null; this.ready = null; }

  close(): void { this.kill(); }

  /** 请求按顺序执行（Blender 单线程）；进程不在就先（重新）启动 */
  request(op: Op, params: Record<string, unknown>): Promise<RpcResult & { restarted: boolean }> {
    const run = async () => {
      let restarted = false;
      if (!this.proc) { restarted = this.everStarted; this.ready = this.start(); }
      try { await this.ready; } catch (e) { return { ok: false, stdout: '', error: (e as Error).message, restarted }; }
      const id = this.nextId++;
      const res = await new Promise<RpcResult>(done => {
        if (!this.proc) {
          done({ ok: false, stdout: '', error: this.lastExit || 'Blender 会话已退出' });
          return;
        }
        const t = setTimeout(() => {
          this.pending.delete(id);
          this.kill();
          done({ ok: false, stdout: '', error: `执行超时（${Math.round((this.o.timeoutMs ?? 120_000) / 1000)} 秒），会话已结束；下次调用会重新启动一个空白会话` });
        }, this.o.timeoutMs ?? 120_000);
        this.pending.set(id, r => { clearTimeout(t); done(r); });
        this.proc.stdin.write(JSON.stringify({ id, op, ...params }) + '\n');
      });
      return { ...res, restarted };
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }
}
