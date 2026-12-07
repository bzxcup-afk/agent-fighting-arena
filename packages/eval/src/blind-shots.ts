import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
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
  look?: 'classic' | 'pbr' | 'toon';
}

export function shotUrl(baseUrl: string, campaign: string, id: string, view: string, look?: BlindShotOptions['look']): string {
  const query = new URLSearchParams({ mode: 'preview', blind: campaign, p1: id, view, clean: '1' });
  if (look) query.set('look', look);
  return baseUrl.replace(/\/$/, '') + '/?' + query.toString();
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
  const baseUrl = (opts.baseUrl ?? 'http://127.0.0.1:5191').replace(/\/$/, '');
  // 独立输出目录通常只有截图，从正在运行的站点读取同一份盲评索引。
  const entries = existsSync(idxFile)
    ? JSON.parse(readFileSync(idxFile, 'utf8')) as BlindEntry[]
    : await fetch(baseUrl + '/campaigns/' + encodeURIComponent(campaign) + '/blind/index.json', { signal: AbortSignal.timeout(10_000) }).then(async response => {
      if (!response.ok || !response.headers.get('content-type')?.includes('json')) {
        throw new Error('找不到盲评索引，请确认竞技场已启动且有盲评集：' + campaign);
      }
      return await response.json() as BlindEntry[];
    });
  if (!Array.isArray(entries) || entries.some(e => !e || typeof e.id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(e.id))) {
    throw new Error('盲评索引包含无效作品别名：' + campaign);
  }
  const view = opts.view ?? 'hero';
  const size = opts.size ?? 640;
  const timeoutMs = opts.timeoutMs ?? 20_000;

  const settingsFile = join(blindDir, 'shot-settings.json');
  const settings = JSON.stringify({ look: opts.look ?? null, view, size });
  const previous = existsSync(settingsFile) ? readFileSync(settingsFile, 'utf8').trim() : null;
  const compatible = previous === settings || (previous === null && opts.look === undefined && view === 'hero' && size === 640);
  const todo = opts.onlyMissing && compatible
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

      let settingsChanged = previous !== settings;
      for (const e of todo) {
        const url = shotUrl(baseUrl, campaign, e.id, view, opts.look);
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
        // 改拍其他风格时先作废旧标记，避免中途退出后把混合的结果当作已完成。
        if (settingsChanged) {
          writeFileSync(settingsFile, 'incomplete\n');
          settingsChanged = false;
        }
        writeFileSync(join(outDir, 'shot.png'), Buffer.from(shot.data, 'base64'));
      }
    } finally {
      cdp.close();
    }
  } finally {
    if (proc.exitCode === null && proc.signalCode === null && proc.pid) {
      const exited = once(proc, 'exit');
      proc.kill();
      await exited;
    }
    // Windows 上 Chrome 子进程可能在主进程退出后短暂占用 profile。
    await rm(profileDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  }

  writeFileSync(settingsFile, settings + '\n');
  return {
    dir: blindDir,
    files: entries.map(e => ({ id: e.id, path: join(blindDir, e.id, 'shot.png') })),
    skipped,
  };
}
