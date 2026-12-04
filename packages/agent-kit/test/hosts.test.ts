import { describe, it, expect } from 'vitest';
import { HOSTS, opencodeConfig } from '../src/hosts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const o = { ws: 'W', mcpConfig: 'W/.mcp.json', promptFile: 'W/TASK.md', maxTurns: 300 };

describe('宿主参数', () => {
  it('claude：无头、严格 MCP、只放行 arena 工具、禁掉内置工具、结构化输出', () => {
    const a = HOSTS.claude.args(o).join(' ');
    for (const s of ['-p', '--strict-mcp-config', 'mcp__arena__', '--disallowedTools', 'Bash', 'Write', 'Edit', 'Read', 'WebFetch', 'WebSearch', 'stream-json', '--max-turns 300']) {
      expect(a, s).toContain(s);
    }
  });
  it('claude：不读用户级 settings（全局 env 可能把 API 指向别的服务），用 CLI 自己的登录', () => {
    const a = HOSTS.claude.args({ ...o, model: 'claude-sonnet-5-5', effort: 'xhigh' });
    const i = a.indexOf('--setting-sources');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(a[i + 1]!.split(',')).not.toContain('user');
    expect(a.join(' ')).toContain('--model claude-sonnet-5-5');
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


const sample = readFileSync(resolve(import.meta.dirname, 'fixtures/opencode-run.jsonl'), 'utf8');

describe('opencode 宿主', () => {
  it('启动参数：json 事件流、--pure、模型、工作区、提示文件作为附件', () => {
    const a = HOSTS.opencode.args({ ws: 'W', mcpConfig: 'M', promptFile: 'P', model: 'opencode-go/deepseek-v4.1-flash', maxTurns: 300 });
    expect(a[0]).toBe('run');
    expect(a).toEqual(expect.arrayContaining(['json', '--pure', '-m', 'opencode-go/deepseek-v4.1-flash', '--dir', 'W', '-f', 'P']));
    // -f 是数组参数，会吞掉后面的消息：消息必须紧跟在 run 后面，-f 放最后
    expect(a[1]).not.toMatch(/^-/);
    expect(a.at(-2)).toBe('-f');
    expect(a.at(-1)).toBe('P');
    expect(HOSTS.opencode.stdinPrompt).toBeFalsy();
  });
  it('opencode.json 只开放 arena 工具，关自动更新与分享，限制步数', () => {
    const c = opencodeConfig({ ws: 'W', mcp: { command: 'node', args: ['cli.ts', 'mcp'], env: { A: '1' } }, maxTurns: 300 }) as Record<string, any>;
    expect(c.tools).toEqual({ '*': false, 'arena_*': true });
    expect(c.mcp.arena).toMatchObject({ type: 'local', command: ['node', 'cli.ts', 'mcp'], environment: { A: '1' }, enabled: true });
    expect(c.autoupdate).toBe(false);
    expect(c.share).toBe('disabled');
    expect(c.agent.build.steps).toBe(300);
    // 防循环询问在无头模式下会被自动拒绝并中止整次尝试：放行
    expect(c.permission).toEqual({ doom_loop: 'allow' });
  });
  it('工具调用：arena_arena_* 记成 arena 调用；用量按 step_finish 汇总', () => {
    const calls = HOSTS.opencode.toolCalls(sample);
    expect(calls).toContain('arena_arena_status');
    const u = HOSTS.opencode.parseUsage(sample);
    expect(u.inputTokens).toBeGreaterThan(0);
    expect(u.outputTokens).toBeGreaterThan(0);
    expect(u.turns).toBeGreaterThan(0);
    expect(u.costUsd).not.toBeNull();
  });
  it('事件流被截断（最后一行不完整）：按已收到的部分汇总，不抛错', () => {
    const cut = sample.slice(0, sample.length - 20);
    expect(() => HOSTS.opencode.parseUsage(cut)).not.toThrow();
  });
});
