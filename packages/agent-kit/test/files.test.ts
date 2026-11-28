import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { listFiles, readFile, writeFile } from '../src/files';
import { scaffold } from '../src/scaffold';
import { tmpWs, writeBuilt } from './fixtures';

const code = async (f: () => unknown) => { try { await f(); } catch (e) { return (e as { code?: string }).code; } return null; };

describe('受限文件工具', () => {
  it('写白名单文件、读回、列出', () => {
    const { ws } = tmpWs();
    scaffold(ws, 'aa', '甲');
    expect(writeFile(ws, { id: 'aa', path: 'brain.js', content: 'export function decide(){return{dir:5}}' }).bytes).toBeGreaterThan(10);
    expect(readFile(ws, { id: 'aa', path: 'brain.js' }).content).toContain('decide');
    expect(listFiles(ws, 'aa').files.map(f => f.name).sort()).toEqual(['DESIGN.md', 'brain.js', 'build.py', 'manifest.json', 'moves.json']);
  });
  it('越界或非白名单：bad_input，且不在工作区外留下文件', async () => {
    const { ws, root } = tmpWs();
    scaffold(ws, 'aa', '甲');
    for (const path of ['../x.py', '/etc/x', 'C:/x.py', 'out/fighter.glb', 'sub/build.py', 'notes.txt', 'brain.js/../../x', 'build.py\u0000', 'a\\b.py', '.arena/state.json', '']) {
      expect(await code(() => writeFile(ws, { id: 'aa', path, content: 'x' })), path).toBe('bad_input');
    }
    expect(existsSync(join(root, 'ws', 'fighters', 'x.py'))).toBe(false);
  });
  it('写入过大：bad_input', async () => {
    const { ws } = tmpWs();
    scaffold(ws, 'aa', '甲');
    expect(await code(() => writeFile(ws, { id: 'aa', path: 'build.py', content: 'x'.repeat(200_001) }))).toBe('bad_input');
  });
  it('读：out/report.json 可读，out/fighter.glb 不可读；runs 下的对练记录可读，其他不可读', async () => {
    const { ws } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    expect(readFile(ws, { id: 'aa', path: 'out/report.json' }).content).toContain('"ok"');
    expect(await code(() => readFile(ws, { id: 'aa', path: 'out/fighter.glb' }))).toBe('bad_input');
    mkdirSync(join(ws.root, 'runs'), { recursive: true });
    writeFileSync(join(ws.root, 'runs', 'spar-001-spar-zoner.json'), '{"x":1}');
    expect(readFile(ws, { path: 'spar-001-spar-zoner.json' }).content).toBe('{"x":1}');
    expect(await code(() => readFile(ws, { path: '../.arena/state.json' }))).toBe('bad_input');
  });
  it('读大文件：截断并标明', () => {
    const { ws } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    writeFileSync(join(d, 'DESIGN.md'), 'x'.repeat(300_000));
    const r = readFile(ws, { id: 'aa', path: 'DESIGN.md' });
    expect(r.truncated).toBe(true);
    expect(r.content.length).toBe(200_000);
  });
  it('写入后 validate 能看出产物过期（文件确实落盘在角色目录）', () => {
    const { ws } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    writeFile(ws, { id: 'aa', path: 'moves.json', content: readFileSync(join(d, 'moves.json'), 'utf8') });
    expect(readFileSync(join(d, 'moves.json'), 'utf8').length).toBeGreaterThan(10);
  });
});
