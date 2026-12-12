import { describe, it, expect } from 'vitest';
import { request } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stageFighter, startPreviewServer } from '../src/preview-server';
import type { FxFile } from '@arena/spec';
import { tmpWs, writeBuilt } from './fixtures';

/** dist 放在一个父目录里，父目录下另有 secret.txt：穿越成功就能读到它 */
function fakeDist(): string {
  const parent = mkdtempSync(join(tmpdir(), 'distp-'));
  writeFileSync(join(parent, 'secret.txt'), 'no');
  const d = join(parent, 'dist');
  mkdirSync(join(d, 'assets'), { recursive: true });
  writeFileSync(join(d, 'index.html'), '<html>arena</html>');
  writeFileSync(join(d, 'assets', 'app.js'), 'console.log(1)');
  return d;
}
/** 发原始路径（fetch 会把 /../ 规范化掉，测不到穿越） */
const raw = (url: string, path: string) => new Promise<number>((ok, fail) => {
  const u = new URL(url);
  request({ host: u.hostname, port: u.port, path, method: 'GET' }, r => { r.resume(); ok(r.statusCode ?? 0); }).on('error', fail).end();
});
const built = (ws: ReturnType<typeof tmpWs>['ws'], o: { brain?: string } = {}) => {
  const dir = writeBuilt(ws.fighterDir('aa'), o);
  writeFileSync(join(dir, 'out', 'fighter.glb'), 'glb');
  writeFileSync(join(dir, 'out', 'anim.json'), '{}');
  return dir;
};

describe('预览静态服务器', () => {
  it('stageFighter 写出 index.json 和角色文件', () => {
    const { ws } = tmpWs();
    const st = stageFighter(built(ws, { brain: 'export function decide(){return{dir:5}}' }), 'aa');
    expect(JSON.parse(readFileSync(join(st, 'fighters', 'index.json'), 'utf8'))).toEqual([{ id: 'aa', files: ['brain.js'] }]);
    for (const f of ['fighter.glb', 'frames.json', 'anim.json', 'moves.json', 'brain.js']) expect(readFileSync(join(st, 'fighters', 'aa', f)).length).toBeGreaterThan(0);
  });
  it('临时 fx 覆盖实际写入 staged 角色，源目录不变', async () => {
    const { ws } = tmpWs();
    const dir = built(ws);
    const original = JSON.stringify({ specVersion: '0.3', moves: {} });
    writeFileSync(join(dir, 'fx.json'), original);
    const override: FxFile = { specVersion: '0.3', moves: { '5L': { trail: { bone: 'hand_R_tip', color: '#ff00aa', width: 80, length: 6 } } } };
    const st = stageFighter(dir, 'aa', override);
    expect(readFileSync(join(dir, 'fx.json'), 'utf8')).toBe(original);
    expect(JSON.parse(readFileSync(join(st, 'fighters', 'aa', 'fx.json'), 'utf8'))).toEqual(override);
    const srv = await startPreviewServer({ dist: fakeDist(), stage: st });
    try { expect(await (await fetch(`${srv.url}/fighters/aa/fx.json`)).json()).toEqual(override); }
    finally { await srv.close(); }
  });
  it('提供 dist 与 fighters，类型正确；未知文件 404', async () => {
    const { ws } = tmpWs();
    const srv = await startPreviewServer({ dist: fakeDist(), stage: stageFighter(built(ws), 'aa') });
    try {
      const get = (p: string) => fetch(srv.url + p);
      expect(await (await get('/')).text()).toContain('arena');
      expect((await get('/assets/app.js')).headers.get('content-type')).toMatch(/javascript/);
      expect((await get('/fighters/index.json')).status).toBe(200);
      expect((await get('/fighters/aa/fighter.glb')).headers.get('content-type')).toMatch(/gltf-binary|octet-stream/);
      expect((await get('/nope.js')).status).toBe(404);
    } finally { await srv.close(); }
  });
  it('路径穿越一律 404', async () => {
    const { ws } = tmpWs();
    const srv = await startPreviewServer({ dist: fakeDist(), stage: stageFighter(built(ws), 'aa') });
    try {
      for (const bad of ['/../secret.txt', '/assets/../../secret.txt', '/%2e%2e/secret.txt', '/fighters/..%2f..%2fsecret.txt', '/fighters/%2e%2e/%2e%2e/secret.txt']) {
        expect(await raw(srv.url, bad), bad).toBe(404);
      }
    } finally { await srv.close(); }
  });
});
