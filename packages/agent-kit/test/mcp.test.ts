import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createServer } from '../src/mcp';
import { TOOLS } from '../src/tools';
import { fakeBuilder, tmpWs } from './fixtures';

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
});
