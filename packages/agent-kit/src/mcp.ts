import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { KitError } from './errors';
import { callTool, TOOLS, type Ctx } from './tools';

export function createServer(ctx: Ctx): McpServer {
  const server = new McpServer({ name: 'agent-fighting-arena', version: '0.3.0' });
  for (const t of TOOLS) {
    server.registerTool(t.name, { description: t.description, inputSchema: t.input }, async (args: unknown) => {
      try {
        const r = await callTool(ctx, t.name, args);
        return { content: [{ type: 'text' as const, text: JSON.stringify(r, null, 2) }] };
      } catch (e) {
        const err = e as KitError;
        return { isError: true, content: [{ type: 'text' as const, text: `[${err.code ?? 'env'}] ${err.message}` }] };
      }
    });
  }
  return server;
}

/** stdio 模式：stdout 专用于 JSON-RPC，先把所有日志改到 stderr */
export async function serveStdio(ctx: Ctx): Promise<void> {
  console.log = console.error;
  console.info = console.error;
  console.debug = console.error;
  await createServer(ctx).connect(new StdioServerTransport());
}
