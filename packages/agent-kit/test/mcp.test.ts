import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createServer, instrumentTransport } from '../src/mcp';
import { TOOLS } from '../src/tools';
import { fakeBuilder, tmpWs, writeBuilt } from './fixtures';

const REPO = resolve(import.meta.dirname, '../../..');
const text = (r: any) => r.content[0].text as string;

describe('MCP 服务', () => {
  it('列出全部工具；成功返回 JSON 文本；错误返回 isError', async () => {
    const t = tmpWs();
    const server = createServer({ ws: t.ws, repoRoot: REPO, fightersRoot: t.fightersRoot, builder: fakeBuilder });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    expect((await client.listTools()).tools.map(x => x.name).sort()).toEqual(TOOLS.map(x => x.name).sort());
    const ok = await client.callTool({ name: 'arena_list_roster', arguments: {} });
    expect(ok.isError ?? false).toBe(false);
    expect(JSON.parse(text(ok)).length).toBe(5);
    // SDK 先按 zod 校验入参，其错误文本不带我们的错误码，所以只断言 isError
    const bad = await client.callTool({ name: 'arena_spar', arguments: { id: 'aa', opponent: 'spar-zoner', n: 0 } });
    expect(bad.isError).toBe(true);
    // 通过 SDK 校验后的执行错误才带我们的错误码
    const ghost = await client.callTool({ name: 'arena_validate', arguments: { id: 'ghost' } });
    expect(ghost.isError).toBe(true);
    expect(text(ghost)).toMatch(/not_found/);
    await client.close();
  });

  it('调用日志：SDK 拒绝的入参、业务失败、成功都有记录，且每次调用只记一条', async () => {
    const t = tmpWs();
    const ctx = { ws: t.ws, repoRoot: REPO, fightersRoot: t.fightersRoot, builder: fakeBuilder };
    const server = createServer(ctx);
    const [a, b] = InMemoryTransport.createLinkedPair();
    instrumentTransport(a, ctx);
    const client = new Client({ name: 'test', version: '0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    const logs = () => readFileSync(join(t.ws.root, '.arena', 'log.jsonl'), 'utf8').trim().split(/\r?\n/).map(l => JSON.parse(l));

    await client.callTool({ name: 'arena_spar', arguments: { id: 'aa', opponent: 'spar-zoner', n: 0 } });
    expect(logs()).toHaveLength(1);
    expect(logs()[0]).toMatchObject({ tool: 'arena_spar', args: { id: 'aa', opponent: 'spar-zoner', n: 0 }, ok: false, result: 'fail' });

    const d = writeBuilt(t.ws.fighterDir('aa'));
    await client.callTool({ name: 'arena_validate', arguments: { id: 'aa' } });
    expect(logs()).toHaveLength(2);
    expect(logs()[1]).toMatchObject({ tool: 'arena_validate', ok: true, result: 'ok' });
    writeFileSync(join(d, 'moves.json'), '{"坏":');
    await client.callTool({ name: 'arena_validate', arguments: { id: 'aa' } });
    expect(logs()).toHaveLength(3);
    expect(logs()[2]).toMatchObject({ tool: 'arena_validate', ok: true, result: 'fail' });
    expect(logs()[2].errors.length).toBeGreaterThan(0);

    await client.callTool({ name: 'arena_validate', arguments: { id: 'ghost' } });
    expect(logs()).toHaveLength(4);
    expect(logs()[3]).toMatchObject({ ok: false, result: 'fail' });
    await client.close();
  });

  it('真实子进程（stdio）：能列工具、能调用工具，stdout 没有被日志污染', async () => {
    const t = tmpWs();
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [resolve(REPO, 'node_modules/tsx/dist/cli.mjs'), resolve(REPO, 'packages/agent-kit/src/cli.ts'), 'mcp', '--workspace', t.ws.root],
      env: { ...process.env, ARENA_FIGHTERS_ROOT: t.fightersRoot } as Record<string, string>,
      stderr: 'pipe',
    });
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(transport);
    expect((await client.listTools()).tools.length).toBe(TOOLS.length);
    await client.callTool({ name: 'arena_scaffold_fighter', arguments: { id: 'aa', name: '甲' } });
    const v = await client.callTool({ name: 'arena_validate', arguments: { id: 'aa' } });
    expect(JSON.parse(text(v)).built).toBe(false);
    const st = await client.callTool({ name: 'arena_status', arguments: {} });
    expect(JSON.parse(text(st)).used.build).toBe(0);
    await client.close();
  }, 60_000);

  it('带 images 的结果在 MCP 里附 PNG 图片内容', async () => {
    const t = tmpWs();
    const dir = writeBuilt(t.ws.fighterDir('aa'));
    writeFileSync(join(dir, 'out', 'fighter.glb'), 'g');
    writeFileSync(join(dir, 'out', 'anim.json'), '{}');
    const dist = mkdtempSync(join(tmpdir(), 'dist-'));
    writeFileSync(join(dist, 'index.html'), '<html></html>');
    const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const shooter = async (_u: string, shots: { name: string }[], out: string) => shots.map(s => { const p = join(out, s.name + '.png'); writeFileSync(p, PNG); return p; });
    const sheet = async (_i: string[], _l: string[], out: string) => { writeFileSync(out, PNG); return out; };
    const server = createServer({ ws: t.ws, repoRoot: REPO, fightersRoot: t.fightersRoot, builder: fakeBuilder, shooter, sheet, dist });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    const r = await client.callTool({ name: 'arena_render_preview', arguments: { id: 'aa', move: '5L' } });
    expect(r.isError ?? false).toBe(false);
    const content = r.content as { type: string; mimeType?: string; data?: string }[];
    const images = content.filter(c => c.type === 'image');
    const listed = (JSON.parse(content[0]!.type === 'text' ? (content[0] as unknown as { text: string }).text : '{}') as { images: string[] }).images;
    expect(images.length).toBe(Math.min(listed.length, 8));
    expect(images.every(c => c.mimeType === 'image/png' && Buffer.from(c.data!, 'base64').equals(PNG))).toBe(true);
    await client.close();
  });
});
