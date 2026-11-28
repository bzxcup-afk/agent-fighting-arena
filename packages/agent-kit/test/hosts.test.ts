import { describe, it, expect } from 'vitest';
import { HOSTS } from '../src/hosts';

const o = { ws: 'W', mcpConfig: 'W/.mcp.json', promptFile: 'W/TASK.md', maxTurns: 300 };

describe('宿主参数', () => {
  it('claude：无头、严格 MCP、只放行 arena 工具、禁掉内置工具、结构化输出', () => {
    const a = HOSTS.claude.args(o).join(' ');
    for (const s of ['-p', '--strict-mcp-config', 'mcp__arena__', '--disallowedTools', 'Bash', 'Write', 'Edit', 'Read', 'WebFetch', 'WebSearch', 'stream-json', '--max-turns 300']) {
      expect(a, s).toContain(s);
    }
  });
  it('grok：无头、不开内置工具、关网页搜索 / 子代理 / 记忆、结构化输出', () => {
    const a = HOSTS.grok.args({ ...o, model: 'grok-4.6', effort: 'xhigh' }).join(' ');
    for (const s of ['--prompt-file', '--disable-web-search', '--no-subagents', '--no-memory', 'streaming-json', '--max-turns 300', '--model grok-4.6', '--reasoning-effort xhigh']) {
      expect(a, s).toContain(s);
    }
  });
  it('从对话记录里找出非 arena 工具调用', () => {
    const t = ['{"type":"tool_use","name":"mcp__arena__arena_status"}', '{"type":"tool_use","name":"Bash"}'].join('\n');
    expect(HOSTS.claude.toolCalls(t)).toEqual(['mcp__arena__arena_status', 'Bash']);
  });
});
