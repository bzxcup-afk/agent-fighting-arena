// 按 .mcp.json 的配置起 MCP 服务，列一次工具后退出：node packages/agent-kit/scripts/smoke-mcp.mjs <.mcp.json>
import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const cfg = JSON.parse(readFileSync(process.argv[2], 'utf8')).mcpServers.arena;
const client = new Client({ name: 'smoke', version: '0' });
await client.connect(new StdioClientTransport({ command: cfg.command, args: cfg.args, stderr: 'inherit' }));
console.log((await client.listTools()).tools.map(t => t.name).join('\n'));
await client.close();
