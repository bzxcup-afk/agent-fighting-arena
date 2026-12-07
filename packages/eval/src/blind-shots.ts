import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BlindEntry } from './blind';

const CHROME_CANDIDATES = [
  process.env.ARENA_CHROME,
  process.env.ProgramFiles && join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  process.env['ProgramFiles(x86)'] && join(process.env['ProgramFiles(x86)'], 'Google', 'Chrome', 'Application', 'chrome.exe'),
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  process.env['ProgramFiles(x86)'] && join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  process.env.ProgramFiles && join(process.env.ProgramFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter((x): x is string => Boolean(x));

export function findChrome(): string {
  for (const p of CHROME_CANDIDATES) if (existsSync(p)) return p;
  throw new Error('找不到 Chrome / Edge 浏览器。请安装 Chrome/Edge 或通过环境变量 ARENA_CHROME 指定可执行文件路径');
}

class CdpClient {
  private ws: WebSocket;
  private seq = 0;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', ev => {
      const msg = JSON.parse(String(ev.data)) as { id?: number; result?: unknown; error?: { message: string } };
      if (msg.id === undefined) return;
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(`CDP ${msg.error.message}`));
      else p.resolve(msg.result);
    });
  }

  static async connect(wsUrl: string): Promise<CdpClient> {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((res, rej) => {
      ws.addEventListener('open', () => res(), { once: true });
      ws.addEventListener('error', () => rej(new Error(`无法连接 Chrome DevTools：${wsUrl}`)), { once: true });
    });
    return new CdpClient(ws);
  }

  send<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T> {
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close(): void {
    this.ws.close();
  }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export interface BlindShotOptions {
  /** 运行中的竞技场页面根地址，默认 http://127.0.0.1:5191 */
  baseUrl?: string;
  /** 机位，默认 hero（3/4 英雄视角） */
  view?: 'hero' | 'front' | 'side' | 'back';
  /** 截图尺寸（正方形），默认 640 */
  size?: number;
  /** 单张超时毫秒，默认 20000 */
  timeoutMs?: number;
  /** 只重拍缺失的图 */
  onlyMissing?: boolean;
}

/**
 * 为盲评集 `public/campaigns/<name>/blind/` 中每件作品截一张双盲外形图（shot.png）。
 * 只用作品别名，不暴露模型名或角色名。
 */
export async function captureBlindShots(
  publicDir: string,
  campaign: string,
  opts: BlindShotOptions = {},
): Promise<{ dir: string; files: { id: string; path: string }[]; skipped: number }> {
  const blindDir = join(publicDir, 'campaigns', campaign, 'blind');
  const idxFile = join(blindDir, 'index.json');
  if (!existsSync(idxFile)) throw new Error(`盲评集不存在：先运行 pnpm eval blind eval/campaigns/${campaign}.json`);
  const entries = JSON.parse(readFileSync(idxFile, 'utf8')) as BlindEntry[];
  const baseUrl = (opts.baseUrl ?? 'http://127.0.0.1:5191').replace(/\/$/, '');
  const view = opts.view ?? 'hero';
  const size = opts.size ?? 640;
  const timeoutMs = opts.timeoutMs ?? 20_000;

  const todo = opts.onlyMissing
    ? entries.filter(e => !existsSync(join(blindDir, e.id, 'shot.png')))
    : entries;
  const skipped = entries.length - todo.length;
  if (!todo.length) {
    return { dir: blindDir, files: entries.map(e => ({ id: e.id, path: join(blindDir, e.id, 'shot.png') })), skipped };
  }

  const chrome = findChrome();
  const profileDir = mkdtempSync(join(tmpdir(), 'arena-shots-'));
  const proc = spawn(chrome, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    `--window-size=${size},${size}`,
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  let wsEndpoint = '';
  let stderrBuf = '';
  const portReady = new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`等待 Chrome DevTools 启动超时：${stderrBuf.slice(-400)}`)), 15_000);
    proc.stderr.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString('utf8');
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]!);
      }
    });
    proc.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`Chrome 提前退出（code ${code}）：${stderrBuf.slice(-400)}`));
    });
  });

  try {
    wsEndpoint = await portReady;
    const port = new URL(wsEndpoint).port;
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json()) as { type: string; webSocketDebuggerUrl?: string }[];
    const pageTarget = targets.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
    if (!pageTarget?.webSocketDebuggerUrl) throw new Error('Chrome 未提供可用的 page target');

    const cdp = await CdpClient.connect(pageTarget.webSocketDebuggerUrl);
    try {
      await cdp.send('Page.enable');
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: size, height: size, deviceScaleFactor: 1, mobile: false });

      for (const e of todo) {
        const url = `${baseUrl}/?mode=preview&blind=${encodeURIComponent(campaign)}&p1=${encodeURIComponent(e.id)}&view=${view}&clean=1`;
        await cdp.send('Page.navigate', { url });
        const deadline = Date.now() + timeoutMs;
        let ready = false;
        while (Date.now() < deadline) {
          const ev = await cdp.send<{ result?: { value?: string } }>('Runtime.evaluate', {
            expression: 'document.body?.dataset?.error ? "ERR:" + document.body.dataset.error : (document.body?.dataset?.ready === "1" ? "OK" : "")',
            returnByValue: true,
          });
          const val = ev.result?.value ?? '';
          if (val.startsWith('ERR:')) throw new Error(`渲染 ${e.id} 失败：${val.slice(4)}`);
          if (val === 'OK') { ready = true; break; }
          await sleep(150);
        }
        if (!ready) throw new Error(`渲染 ${e.id} 超时（${timeoutMs}ms），请确认 ${baseUrl} 正在运行`);
        // 额外等两帧确保阴影和材质稳定
        await cdp.send('Runtime.evaluate', {
          expression: 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))',
          awaitPromise: true,
        });
        const shot = await cdp.send<{ data: string }>('Page.captureScreenshot', { format: 'png' });
        const outDir = join(blindDir, e.id);
        mkdirSync(outDir, { recursive: true });
        writeFileSync(join(outDir, 'shot.png'), Buffer.from(shot.data, 'base64'));
      }
    } finally {
      cdp.close();
    }
  } finally {
    proc.kill();
    await sleep(200);
    rmSync(profileDir, { recursive: true, force: true });
  }

  return {
    dir: blindDir,
    files: entries.map(e => ({ id: e.id, path: join(blindDir, e.id, 'shot.png') })),
    skipped,
  };
}
