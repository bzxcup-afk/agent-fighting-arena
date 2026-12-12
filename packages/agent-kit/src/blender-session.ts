import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { blenderEnv, findBlender, formatExit, KIT_DIR } from '@arena/bake/blender';
import { ensureDockerImage, IMAGE, parseDockerBin, skeletonArgs } from './container';

export interface SpawnSpec { command: string; args: string[]; onClose?: () => void }
export interface RpcResult { ok: boolean; stdout: string; error: string | null; data?: Record<string, unknown> }
type Op = 'exec' | 'reset' | 'load' | 'render';

export const SERVER_PY = resolve(import.meta.dirname, '../blender/session_server.py');

export function blenderSpawn(): SpawnSpec | null {
  const bin = findBlender();
  return bin ? { command: bin, args: ['-b', '--factory-startup', '--python', SERVER_PY, '--', KIT_DIR] } : null;
}

export function containerSpawn(ws: string, o: { image?: string; docker?: string } = {}): SpawnSpec {
  const image = o.image ?? IMAGE;
  const docker = o.docker ?? 'docker';
  ensureDockerImage(docker, image);
  const { cmd, prefix } = parseDockerBin(docker);
  const name = `${process.env.ARENA_RUN_ID ?? 'arena'}-session-${randomUUID().slice(0, 8)}`;
  const serverDir = resolve(import.meta.dirname, '../blender');
  return {
    command: cmd,
    args: [
      ...prefix, 'run', '-i', '--rm', '--name', name, '--network', 'none', '--memory', '4g', '--cpus', '2', ...skeletonArgs(),
      '-v', `${resolve(ws)}:/ws`,
      '-v', `${resolve(KIT_DIR)}:/kit:ro`,
      '-v', `${serverDir}:/kit-server:ro`,
      image, '/opt/blender/blender', '-b', '--factory-startup', '--python', '/kit-server/session_server.py', '--', '/kit',
    ],
    onClose: () => {
      try { execFileSync(cmd, [...prefix, 'rm', '-f', name], { stdio: 'ignore', timeout: 10_000, windowsHide: true }); } catch { /* 忽略清理失败 */ }
    },
  };
}

const PREFIX = 'ARENA_RPC ';

export class BlenderSession {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private curSpec: SpawnSpec | null = null;
  private ready: Promise<void> | null = null;
  private pending = new Map<number, (r: RpcResult) => void>();
  private nextId = 1;
  private queue: Promise<unknown> = Promise.resolve();
  private everStarted = false;
  private lastExit = '';

  constructor(private readonly spec: SpawnSpec | (() => SpawnSpec), private readonly o: { timeoutMs?: number; startTimeoutMs?: number } = {}) {}

  get alive(): boolean { return this.proc !== null; }

  private start(): Promise<void> {
    let spec: SpawnSpec;
    let p: ChildProcessWithoutNullStreams;
    try {
      spec = typeof this.spec === 'function' ? this.spec() : this.spec;
      this.curSpec = spec;
      p = spawn(spec.command, spec.args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: blenderEnv() });
    } catch (e) {
      return Promise.reject(new Error(`Blender 会话启动失败：${(e as Error).message}`));
    }
    this.proc = p;
    this.everStarted = true;
    let stderrTail = '';
    p.stderr.on('data', d => { stderrTail = (stderrTail + d).slice(-4000); });
    // 进程在写入时恰好退出会触发 EPIPE；没有监听器会变成未捕获异常，拖垮整个 MCP 服务
    p.stdin.on('error', () => undefined);
    const ready = new Promise<void>((ok, fail) => {
      const t = setTimeout(() => { this.kill(); fail(new Error('Blender 会话启动超时')); }, this.o.startTimeoutMs ?? 120_000);
      /** 进程不可用（退出或启动失败）：结束所有等待中的请求 */
      const down = (msg: string) => {
        clearTimeout(t);
        if (this.proc === p) {
          this.lastExit = msg;
          this.proc = null;
          this.ready = null;
          for (const [, done] of this.pending) done({ ok: false, stdout: '', error: msg });
          this.pending.clear();
        }
        fail(new Error(msg));
      };
      createInterface({ input: p.stdout }).on('line', line => {
        // 协议行可能粘在 Blender 没换行的杂项输出后面：按前缀在行内的位置取，不要求行首
        const at = line.indexOf(PREFIX);
        if (this.proc !== p || at < 0) return; // 忽略已替换进程或 Blender 的杂项输出
        let msg: RpcResult & { id: number; ready?: boolean };
        try { msg = JSON.parse(line.slice(at + PREFIX.length)); } catch { return; } // 用户代码打印的伪协议行
        if (typeof msg?.id !== 'number') return;
        if (msg.id === 0) { clearTimeout(t); return msg.ok ? ok() : fail(new Error(msg.error ?? 'Blender 会话启动失败')); }
        this.pending.get(msg.id)?.({ ok: msg.ok, stdout: msg.stdout ?? '', error: msg.error ?? null, ...(msg.data ? { data: msg.data } : {}) });
        this.pending.delete(msg.id);
      });
      p.on('error', e => down(`Blender 会话进程无法启动或已出错：${e.message}`));
      p.on('exit', (code, sig) => down(`Blender 会话进程退出（退出码 ${code === null ? '—' : formatExit(code)}${sig ? `，信号 ${sig}` : ''}）${stderrTail ? '：' + stderrTail.slice(-500) : ''}`));
    });
    ready.catch(() => undefined);
    return ready;
  }

  /** 结束进程，并立即结束所有等待中的请求（不必等超时） */
  private kill(): void {
    this.proc?.kill();
    const spec = this.curSpec;
    this.curSpec = null;
    spec?.onClose?.();
    this.proc = null;
    this.ready = null;
    for (const [, done] of this.pending) done({ ok: false, stdout: '', error: 'Blender 会话已结束' });
    this.pending.clear();
  }

  close(): void { this.kill(); }

  /** 请求按顺序执行（Blender 单线程）；进程不在就先（重新）启动 */
  request(op: Op, params: Record<string, unknown>): Promise<RpcResult & { restarted: boolean }> {
    const run = async () => {
      let restarted = false;
      if (!this.proc) { restarted = this.everStarted; this.ready = this.start(); this.ready.catch(() => undefined); }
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
        this.proc.stdin.write(JSON.stringify({ id, op, ...params }) + '\n', err => {
          if (err && this.pending.has(id)) { this.pending.delete(id); clearTimeout(t); done({ ok: false, stdout: '', error: `写入 Blender 会话失败：${err.message}` }); }
        });
      });
      return { ...res, restarted };
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }
}
