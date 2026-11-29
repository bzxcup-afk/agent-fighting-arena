import { readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js';
import { KitError } from './errors';
import { callTool, closeDefaultSession, toolsFor, type Ctx } from './tools';

// 我们自己的处理函数收到过的请求 id（按 ctx 区分）。没出现在这里的 tools/call 说明被 SDK 在到达处理函数之前就拒绝了
const handled = new WeakMap<Ctx, Set<string | number>>();

export function createServer(ctx: Ctx): McpServer {
  const server = new McpServer({ name: 'agent-fighting-arena', version: '0.3.0' });
  for (const t of toolsFor(ctx.ws)) {
    server.registerTool(t.name, { description: t.description, inputSchema: t.input }, async (args: unknown, extra: { requestId: string | number }) => {
      let set = handled.get(ctx); if (!set) handled.set(ctx, set = new Set());
      set.add(extra.requestId);
      try {
        const r = await callTool(ctx, t.name, args);
        const content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[] = [
          { type: 'text' as const, text: JSON.stringify(r, null, 2) },
        ];
        const imgs = (r as { images?: unknown } | null)?.images;
        if (Array.isArray(imgs)) {
          for (const p of imgs.slice(0, 8)) {
            if (typeof p === 'string') {
              content.push({ type: 'image' as const, data: readFileSync(p).toString('base64'), mimeType: 'image/png' });
            }
          }
        }
        return { content };
      } catch (e) {
        const err = e as KitError;
        return { isError: true, content: [{ type: 'text' as const, text: `[${err.code ?? 'env'}] ${err.message}` }] };
      }
    });
  }
  return server;
}

/**
 * 给传输层挂日志：SDK 先按 inputSchema 校验入参，不合法的 tools/call 不会进入我们的处理函数，callTool 记不到。
 * 这里记住收到的 tools/call（id → 名字和参数），在响应发出时若该 id 没被处理函数认领、且响应是错误，就补写一条失败日志。
 * 必须在 server.connect(transport) 之前调用（connect 会设置 onmessage；这里用访问器包住它）。
 */
export function instrumentTransport(transport: Transport, ctx: Ctx): void {
  const pending = new Map<string | number, { name: string; args: unknown }>();
  let inner: Transport['onmessage'];
  Object.defineProperty(transport, 'onmessage', {
    configurable: true, enumerable: true,
    get: () => inner && ((m: JSONRPCMessage, x?: unknown) => {
      const r = m as { id?: string | number; method?: string; params?: { name?: unknown; arguments?: unknown } };
      if (r.method === 'tools/call' && r.id !== undefined) pending.set(r.id, { name: String(r.params?.name), args: r.params?.arguments ?? {} });
      (inner as (m: JSONRPCMessage, x?: unknown) => void)(m, x);
    }),
    set: (fn) => { inner = fn; },
  });
  const send = transport.send.bind(transport);
  transport.send = async (m, o) => {
    const r = m as { id?: string | number; error?: { message?: string }; result?: { isError?: boolean; content?: { text?: string }[] } };
    const p = r.id !== undefined ? pending.get(r.id) : undefined;
    if (p) {
      pending.delete(r.id!);
      const claimed = handled.get(ctx)?.delete(r.id!);
      const text = r.error?.message ?? (r.result?.isError ? r.result.content?.[0]?.text : undefined);
      if (!claimed && text !== undefined) {
        try { ctx.ws.log({ tool: p.name, args: p.args, ok: false, result: 'fail', summary: text }); } catch { /* 日志写失败不能影响响应 */ }
      }
    }
    return send(m, o);
  };
}

/** stdio 模式：stdout 专用于 JSON-RPC，先把所有日志改到 stderr */
export async function serveStdio(ctx: Ctx): Promise<void> {
  console.log = console.error;
  console.info = console.error;
  console.debug = console.error;
  process.stdin.on('end', closeDefaultSession);
  process.on('SIGTERM', closeDefaultSession);
  const transport = new StdioServerTransport();
  instrumentTransport(transport, ctx);
  await createServer(ctx).connect(transport);
}
