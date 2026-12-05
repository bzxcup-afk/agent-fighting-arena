import { describe, it, expect } from 'vitest';
import { HOSTS, codexSkillPaths, dshPatch, opencodeConfig } from '../src/hosts';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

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

const codexSample = readFileSync(resolve(import.meta.dirname, 'fixtures/codex-exec.jsonl'), 'utf8');
const codexMcp = { command: 'node', args: ['E:/x/cli.ts', 'mcp', '--workspace', 'W'], env: { ARENA_RUN_ID: 'r1' } };

describe('codex 宿主', () => {
  const a = HOSTS.codex.args({ ...o, model: 'gpt-6.2-astra', effort: 'xhigh', mcp: codexMcp, skillPaths: ['C:/u/.codex/skills/foo/SKILL.md', 'C:/u/.agents/skills/bar/SKILL.md'] });
  const cfg = (k: string) => a.filter((x, i) => a[i - 1] === '-c' && x.startsWith(k + '=')).map(x => x.slice(k.length + 1));
  it('无头 exec：json 事件、不留会话、不读用户配置与规则、只读沙箱、工作区、模型与推理强度、提示走标准输入', () => {
    expect(a[0]).toBe('exec');
    for (const s of ['--json', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules']) expect(a, s).toContain(s);
    expect(a[a.indexOf('-s') + 1]).toBe('read-only');
    expect(a[a.indexOf('-C') + 1]).toBe('W');
    expect(a[a.indexOf('-m') + 1]).toBe('gpt-6.2-astra');
    expect(cfg('model_reasoning_effort')).toEqual(['"xhigh"']);
    expect(a.at(-1)).toBe('-');
    expect(HOSTS.codex.stdinPrompt).toBe(true);
  });
  it('关掉内置工具：shell、补丁之外的执行、看图、生图、浏览器、电脑操作、应用、插件、钩子、子代理、技能搜索、目标、记忆；网页搜索关', () => {
    const off = a.filter((x, i) => a[i - 1] === '--disable');
    for (const f of ['shell_tool', 'unified_exec', 'view_image', 'image_generation', 'browser_use', 'computer_use', 'in_app_browser', 'apps', 'plugins', 'hooks', 'multi_agent', 'skill_search', 'tool_suggest', 'sleep_tool', 'goals', 'memories']) expect(off, f).toContain(f);
    expect(cfg('web_search')).toEqual(['"disabled"']);
    expect(cfg('approval_policy')).toEqual(['"never"']);
  });
  it('技能：内置技能关，用户技能逐个按路径关', () => {
    expect(cfg('skills.bundled.enabled')).toEqual(['false']);
    const s = cfg('skills.config')[0]!;
    expect(s).toContain('path = "C:/u/.codex/skills/foo/SKILL.md", enabled = false');
    expect(s).toContain('path = "C:/u/.agents/skills/bar/SKILL.md", enabled = false');
  });
  it('arena MCP 经 -c 注入，工具调用自动批准（否则无头模式卡在审批）', () => {
    expect(cfg('mcp_servers.arena.command')).toEqual(['"node"']);
    expect(cfg('mcp_servers.arena.args')).toEqual(['["E:/x/cli.ts", "mcp", "--workspace", "W"]']);
    expect(cfg('mcp_servers.arena.env')).toEqual(['{ ARENA_RUN_ID = "r1" }']);
    expect(cfg('mcp_servers.arena.default_tools_approval_mode')).toEqual(['"approve"']);
  });
  it('没有技能时不写 skills.config', () => {
    const b = HOSTS.codex.args({ ...o, mcp: codexMcp, skillPaths: [] });
    expect(b.some(x => x.startsWith('skills.config='))).toBe(false);
  });
  it('工具调用：mcp_tool_call 记成 <server>__<tool>，其他条目类型记成 codex:<类型>；只数完成事件', () => {
    expect(HOSTS.codex.toolCalls(codexSample)).toEqual(['arena__arena_status']);
    const t = [
      '{"type":"item.started","item":{"type":"command_execution","command":"ls"}}',
      '{"type":"item.completed","item":{"type":"command_execution","command":"ls"}}',
      '{"type":"item.completed","item":{"type":"mcp_tool_call","server":"other","tool":"x"}}',
      '{"type":"item.completed","item":{"type":"agent_message","text":"hi"}}',
      '{"type":"item.completed","item":{"type":"reasoning","text":"..."}}',
      '{"type":"item.completed","item":{"type":"error","message":"warn"}}',
    ].join('\n');
    expect(HOSTS.codex.toolCalls(t)).toEqual(['codex:command_execution', 'other__x']);
  });
  it('用量：turn.completed 累加；输入不含缓存命中；没有美元成本；轮数 = 工具调用次数', () => {
    const u = HOSTS.codex.parseUsage(codexSample);
    expect(u).toEqual({ inputTokens: 54993 - 30080, outputTokens: 59, costUsd: null, model: null, turns: 1 });
    expect(HOSTS.codex.parseUsage('')).toEqual({ inputTokens: null, outputTokens: null, costUsd: null, model: null, turns: null });
  });
});

describe('codex 技能扫描', () => {
  it('列出各目录下一层的 SKILL.md（正斜杠路径），目录不存在跳过', () => {
    const root = mkdtempSync(join(tmpdir(), 'cx-'));
    for (const d of ['a/one', 'a/two', 'b/three']) { mkdirSync(join(root, d), { recursive: true }); writeFileSync(join(root, d, 'SKILL.md'), '#'); }
    mkdirSync(join(root, 'a/noskill'), { recursive: true });
    const got = codexSkillPaths([join(root, 'a'), join(root, 'b'), join(root, 'missing')]);
    expect(got.map(p => p.slice(p.indexOf('/a/') >= 0 ? p.indexOf('/a/') : p.indexOf('/b/')))).toEqual(['/a/one/SKILL.md', '/a/two/SKILL.md', '/b/three/SKILL.md']);
    expect(got.every(p => !p.includes(String.fromCharCode(92)))).toBe(true); // 不含反斜杠
  });
});

const dshSample = readFileSync(resolve(import.meta.dirname, 'fixtures/dsh-session.jsonl'), 'utf8');

describe('dsh 宿主（DeepSeek Harness）', () => {
  it('启动参数：headless 一次性运行、叠加工作区 patch、任务正文作为最后一个参数；不给标准输入', () => {
    const a = HOSTS.dsh.args({ ws: 'W', mcpConfig: 'M', promptFile: 'P', prompt: '任务正文', maxTurns: 300 });
    expect(a).toEqual(['--profile', 'headless', '--patch', join('W', '.arena', 'dsh.patch.yml'), '任务正文']);
    expect(HOSTS.dsh.stdinPrompt).toBeFalsy();
  });
  it('patch：内置工具与技能、说明文件、计划模式、标题模型全关；arena MCP 插入；模型与推理强度；会话日志不压缩、写到指定目录', () => {
    const p = dshPatch({ mcp: { command: 'node', args: ['cli.ts', 'mcp'], env: { A: '1' } }, model: 'deepseek-v4-pro', effort: 'max', sessionsRoot: 'W/.arena/dsh-home/sessions' }) as Record<string, any>[];
    const disabled = p.filter(e => e.disabled === true).map(e => e.id);
    for (const id of ['tool-bash', 'tool-pwsh', 'tool-jobs', 'tool-fs', 'tool-fs-search', 'agent-instructions', 'skill-filesystem', 'tool-skill',
      'tool-subagent', 'tool-subagent-fork', 'tool-subagent-control', 'tool-subagent-list-agents', 'tool-workflow', 'tool-todo', 'tool-goal', 'tool-ralph',
      'tool-web', 'web-search-deepseek', 'web-fetch-http', 'plan-mode', 'session-title-llm']) expect(disabled).toContain(id);
    expect(p.find(e => e.id === 'session-persistence-jsonl')?.config).toEqual({ root: 'W/.arena/dsh-home/sessions', compression: 'none' });
    expect(p.find(e => e.id === 'agent-default-model')?.config).toEqual({ provider: 'deepseek-official', model: 'deepseek-v4-pro' });
    expect(p.find(e => e.id === 'llm-deepseek')?.config).toEqual({ reasoningEffort: 'max' });
    const ins = p.find(e => e.insert)?.insert[0];
    expect(ins).toEqual({ id: 'mcp-arena', name: '@deepseek-ai/dsh-mcp-client', config: { serverName: 'arena', transport: 'stdio', command: 'node', args: ['cli.ts', 'mcp'], env: { A: '1' } } });
  });
  it('patch：没给推理强度就不改 llm-deepseek（用它的默认）', () => {
    const p = dshPatch({ mcp: { command: 'node', args: [], env: {} }, model: 'deepseek-v4-pro', sessionsRoot: 'S' }) as Record<string, any>[];
    expect(p.find(e => e.id === 'llm-deepseek')).toBeUndefined();
  });
  it('会话日志：工具调用取 tool/call 的 name；用量按每步 assistant/message 累加（输入不含缓存命中，输出含推理）；模型取请求头', () => {
    expect(HOSTS.dsh.toolCalls(dshSample)).toEqual(['mcp__arena__arena_get_spec', 'mcp__arena__arena_read_file']);
    expect(HOSTS.dsh.parseUsage(dshSample)).toEqual({ inputTokens: 2768 + 1369, outputTokens: 826 + 4124, costUsd: null, model: 'deepseek-v4-pro', turns: 2 });
  });
  it('没有会话日志（只有最终回答文本）：用量为空，不抛错', () => {
    expect(HOSTS.dsh.parseUsage('final answer only')).toEqual({ inputTokens: null, outputTokens: null, costUsd: null, model: null, turns: null });
    expect(HOSTS.dsh.toolCalls('final answer only')).toEqual([]);
  });
});
