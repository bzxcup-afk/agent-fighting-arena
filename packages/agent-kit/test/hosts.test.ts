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
  it('grok：无头、禁用文件与命令工具、只开 MCP 通道、关网页搜索 / 子代理 / 记忆、结构化输出', () => {
    const a = HOSTS.grok.args({ ...o, model: 'grok-4.6', effort: 'xhigh' }).join(' ');
    for (const s of [
      '--prompt-file', '--tools search_tool,use_tool', '--disallowed-tools',
      'run_terminal_command', 'read_file', 'list_dir', 'write', 'image_gen',
      '--allow arena__*', '--disable-web-search', '--no-subagents', '--no-memory',
      'streaming-json', '--max-turns 300', '--model grok-4.6', '--reasoning-effort xhigh',
    ]) {
      expect(a, s).toContain(s);
    }
  });
  it('从对话记录里找出非 arena 工具调用（含 claude 与 grok 格式）', () => {
    const t = ['{"type":"tool_use","name":"mcp__arena__arena_status"}', '{"type":"tool_use","name":"Bash"}'].join('\n');
    expect(HOSTS.claude.toolCalls(t)).toEqual(['mcp__arena__arena_status', 'Bash']);
    const gt = [
      '{"type":"tool_call","toolName":"list_dir","rawInput":{"target_directory":"."}}',
      '{"type":"tool_call","toolName":"read_file","rawInput":{"target_file":"TASK.md"}}',
      '{"type":"tool_call","toolName":"use_tool","rawInput":{"tool_name":"arena__arena_status"}}',
    ].join('\n');
    expect(HOSTS.grok.toolCalls(gt)).toEqual(['list_dir', 'read_file', 'arena__arena_status']);
  });
});
