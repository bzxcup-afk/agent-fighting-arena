import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, posix, resolve, sep } from 'node:path';
import type { FxFile } from '@arena/spec';

export const DIST_DIR = resolve(import.meta.dirname, '../../../apps/arena/dist');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
};

export function stageFighter(fighterDir: string, id: string, fxOverride?: FxFile): string {
  const stage = mkdtempSync(join(tmpdir(), 'arena-preview-'));
  const dst = join(stage, 'fighters', id);
  mkdirSync(dst, { recursive: true });
  for (const f of ['fighter.glb', 'frames.json', 'anim.json']) {
    copyFileSync(join(fighterDir, 'out', f), join(dst, f));
  }
  copyFileSync(join(fighterDir, 'moves.json'), join(dst, 'moves.json'));
  const files = ['brain.js', 'manifest.json', 'fx.json'].filter(f => existsSync(join(fighterDir, f)) || (f === 'fx.json' && fxOverride));
  for (const f of files) {
    if (f === 'fx.json' && fxOverride) writeFileSync(join(dst, f), JSON.stringify(fxOverride));
    else copyFileSync(join(fighterDir, f), join(dst, f));
  }
  writeFileSync(join(stage, 'fighters', 'index.json'), JSON.stringify([{ id, files }]));
  return stage;
}

function safeResolve(baseDir: string, relUrl: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(relUrl);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const parts = decoded.split('/');
  if (parts.some(p => p === '..')) return null;
  const normalized = posix.normalize('/' + decoded).replace(/^\/+/, '');
  if (!normalized || normalized.split('/').some(p => p === '..')) return null;
  const root = resolve(baseDir);
  const full = resolve(root, normalized);
  if (!full.startsWith(root + sep)) return null;
  return full;
}

export async function startPreviewServer(o: { dist: string; stage: string }): Promise<{ url: string; close(): Promise<void> }> {
  const server = createServer((req, res) => {
    const rawPath = (req.url ?? '/').split('?')[0] ?? '/';
    let file: string | null = null;
    if (rawPath.startsWith('/fighters/')) {
      file = safeResolve(join(o.stage, 'fighters'), rawPath.slice('/fighters/'.length));
    } else {
      const rel = rawPath === '/' ? 'index.html' : rawPath.replace(/^\/+/, '');
      file = safeResolve(o.dist, rel);
    }
    if (!file || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end('Not Found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });

  await new Promise<void>((ok, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => ok());
  });
  const addr = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${addr.port}`,
    close: async () => {
      await new Promise<void>(ok => server.close(() => ok()));
      rmSync(o.stage, { recursive: true, force: true });
    },
  };
}
