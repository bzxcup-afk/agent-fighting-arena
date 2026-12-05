import { existsSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';

export interface Usage {
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  model: string | null;
  turns: number | null;
}

export interface HostArgs {
  ws: string;
  mcpConfig: string;
  promptFile: string;
  model?: string;
  effort?: string;
  maxTurns: number;
  /** codex：arena MCP 的启动方式（codex 只能经 -c 注入，不读 .mcp.json） */
  mcp?: { command: string; args: string[]; env: Record<string, string> };
  /** codex：要逐个关掉的用户技能（SKILL.md 路径） */
  skillPaths?: string[];
  /** dsh：任务正文（headless 只收命令行参数；模型没有文件工具，读不到 TASK.md） */
  prompt?: string;
}

export type HostId = 'claude' | 'grok' | 'opencode' | 'codex' | 'dsh' | 'antigravity';
/** 由运行器启动进程的宿主；antigravity 是手动宿主（人在桌面应用里开对话），没有命令行 */
export type AutoHostId = Exclude<HostId, 'antigravity'>;

export interface HostSpec {
  id: AutoHostId;
  command: string;
  stdinPrompt?: boolean;
  args(o: HostArgs): string[];
  parseUsage(transcript: string): Usage;
  toolCalls(transcript: string): string[];
}

const CLAUDE_DISALLOWED = [
  'Bash', 'PowerShell', 'Edit', 'Write', 'Read', 'Glob', 'Grep',
  'WebFetch', 'WebSearch', 'NotebookEdit', 'Task', 'Agent',
].join(',');

const GROK_DISALLOWED = [
  'run_terminal_command', 'read_file', 'search_replace', 'list_dir', 'grep',
  'kill_command_or_subagent', 'todo_write', 'get_command_or_subagent_output', 'monitor',
  'workflow', 'enter_plan_mode', 'exit_plan_mode', 'ask_user_question', 'send_feedback',
  'image_gen', 'image_edit', 'image_to_video', 'reference_to_video', 'write',
].join(',');

function parseJsonLines(transcript: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const raw of transcript.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith('{')) continue;
    try {
      const obj = JSON.parse(line);
      if (obj && typeof obj === 'object') out.push(obj as Record<string, unknown>);
    } catch { /* 忽略非 JSON 行 */ }
  }
  return out;
}

function collectToolCalls(transcript: string): string[] {
  const names: string[] = [];
  for (const obj of parseJsonLines(transcript)) {
    if (obj.type === 'tool_call') {
      const raw = obj.rawInput as { tool_name?: unknown } | undefined;
      const n = typeof raw?.tool_name === 'string'
        ? raw.tool_name
        : typeof obj.toolName === 'string'
          ? obj.toolName
          : typeof obj.name === 'string'
            ? obj.name
            : null;
      if (n) names.push(n);
    } else if (obj.type === 'tool_use' && typeof obj.name === 'string') {
      names.push(obj.name);
    }
    const msg = obj.message as { content?: unknown } | undefined;
    const blocks = Array.isArray(msg?.content) ? msg!.content : Array.isArray(obj.content) ? obj.content : null;
    if (blocks) {
      for (const b of blocks) {
        if (b && typeof b === 'object' && (b as { type?: unknown }).type === 'tool_use' && typeof (b as { name?: unknown }).name === 'string') {
          names.push((b as { name: string }).name);
        }
      }
    }
  }
  return names;
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function extractUsage(transcript: string): Usage {
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  let sumIn = 0;
  let sumOut = 0;
  let sawTurnUsage = false;
  let costUsd: number | null = null;
  let model: string | null = null;
  let turns: number | null = null;

  for (const obj of parseJsonLines(transcript)) {
    if (typeof obj.model === 'string' && obj.model) model = obj.model;
    const msg = obj.message as { model?: unknown; usage?: Record<string, unknown> } | undefined;
    if (typeof msg?.model === 'string' && msg.model) model = msg.model;
    if (obj.modelUsage && typeof obj.modelUsage === 'object') {
      const first = Object.keys(obj.modelUsage as Record<string, unknown>)[0];
      if (first) model = first;
    }

    const t = num(obj.num_turns) ?? num(obj.turns);
    if (t !== null) turns = t;

    const c = num(obj.total_cost_usd) ?? num(obj.cost_usd) ?? num(obj.costUsd);
    if (c !== null) costUsd = c;

    const u = (obj.usage ?? msg?.usage) as Record<string, unknown> | undefined;
    if (u && typeof u === 'object') {
      const i = num(u.input_tokens) ?? num(u.inputTokens);
      const o = num(u.output_tokens) ?? num(u.outputTokens);
      if (obj.type === 'result') {
        if (i !== null) inputTokens = i;
        if (o !== null) outputTokens = o;
      } else if (i !== null || o !== null) {
        sawTurnUsage = true;
        sumIn += i ?? 0;
        sumOut += o ?? 0;
      }
    }
  }

  if (inputTokens === null && sawTurnUsage) inputTokens = sumIn;
  if (outputTokens === null && sawTurnUsage) outputTokens = sumOut;
  return { inputTokens, outputTokens, costUsd, model, turns };
}

/** opencode 工作区配置：只开放 arena MCP 工具（内置工具全关）；关自动更新与分享；限制步数 */
export function opencodeConfig(o: { ws: string; mcp: { command: string; args: string[]; env: Record<string, string> }; maxTurns: number }): object {
  return {
    $schema: 'https://opencode.ai/config.json',
    autoupdate: false,
    share: 'disabled',
    mcp: { arena: { type: 'local', command: [o.mcp.command, ...o.mcp.args], environment: o.mcp.env, enabled: true } },
    tools: { '*': false, 'arena_*': true },
    // 同一工具同一输入连续 3 次会触发防循环询问；无头模式下询问被自动拒绝并中止整次尝试，所以放行
    permission: { doom_loop: 'allow' },
    agent: { build: { steps: o.maxTurns } },
  };
}

type OcEvent = { type?: unknown; part?: { tool?: unknown; tokens?: { input?: unknown; output?: unknown; reasoning?: unknown }; cost?: unknown } };

/** opencode `run --format json`：工具调用在 tool_use 事件的 part.tool（MCP 工具带服务器名前缀，如 arena_arena_spar） */
function opencodeToolCalls(transcript: string): string[] {
  return (parseJsonLines(transcript) as OcEvent[])
    .filter(o => o.type === 'tool_use' && typeof o.part?.tool === 'string')
    .map(o => o.part!.tool as string);
}

/** opencode 的用量：每个 step_finish 带本步 tokens 与 cost，逐步累加；输入不含缓存命中（与 claude 的 input_tokens 同口径），输出含推理 */
function opencodeUsage(transcript: string): Usage {
  let input = 0, output = 0, cost = 0, steps = 0, sawCost = false;
  for (const o of parseJsonLines(transcript) as OcEvent[]) {
    if (o.type !== 'step_finish') continue;
    steps++;
    input += num(o.part?.tokens?.input) ?? 0;
    output += (num(o.part?.tokens?.output) ?? 0) + (num(o.part?.tokens?.reasoning) ?? 0);
    const c = num(o.part?.cost);
    if (c !== null) { cost += c; sawCost = true; }
  }
  return { inputTokens: steps ? input : null, outputTokens: steps ? output : null, costUsd: sawCost ? cost : null, model: null, turns: steps || null };
}

/** codex 的内置能力全关，只留 MCP。`exec`（code mode 入口）不能关：模型经它调用 MCP 工具；shell 关了它也碰不到文件 */
const CODEX_DISABLED_FEATURES = [
  'shell_tool', 'unified_exec', 'view_image', 'image_generation', 'browser_use', 'computer_use', 'in_app_browser',
  'apps', 'plugins', 'hooks', 'multi_agent', 'skill_search', 'tool_suggest', 'sleep_tool', 'goals', 'memories',
];

/** codex 会把这些目录下的技能列进提示：~/.codex/skills、~/.agents/skills（各取下一层的 SKILL.md） */
export function codexSkillPaths(dirs: string[]): string[] {
  const out: string[] = [];
  for (const d of dirs) {
    if (!existsSync(d)) continue;
    for (const name of readdirSync(d).sort()) {
      const f = join(d, name, 'SKILL.md');
      if (existsSync(f)) out.push(f.split(sep).join('/'));
    }
  }
  return out;
}

const tomlStr = (v: string) => JSON.stringify(v);

type CxEvent = { type?: unknown; item?: { type?: unknown; server?: unknown; tool?: unknown }; usage?: Record<string, unknown> };
const CODEX_NON_TOOL_ITEMS = new Set(['agent_message', 'reasoning', 'error', 'todo_list']);

/** codex `exec --json`：工具调用是 item.completed 里的条目；MCP 条目带 server / tool */
function codexToolCalls(transcript: string): string[] {
  const out: string[] = [];
  for (const e of parseJsonLines(transcript) as CxEvent[]) {
    if (e.type !== 'item.completed' || typeof e.item?.type !== 'string' || CODEX_NON_TOOL_ITEMS.has(e.item.type)) continue;
    out.push(e.item.type === 'mcp_tool_call' ? `${String(e.item.server)}__${String(e.item.tool)}` : `codex:${e.item.type}`);
  }
  return out;
}

/** codex 的用量：每个 turn.completed 带 input / cached_input / output；输入扣掉缓存命中（与 claude 的 input_tokens 同口径）。ChatGPT 登录不按次计费，没有美元成本 */
function codexUsage(transcript: string): Usage {
  let input = 0, output = 0, sawTurn = false;
  for (const e of parseJsonLines(transcript) as CxEvent[]) {
    if (e.type !== 'turn.completed' || !e.usage) continue;
    sawTurn = true;
    input += (num(e.usage.input_tokens) ?? 0) - (num(e.usage.cached_input_tokens) ?? 0);
    output += num(e.usage.output_tokens) ?? 0;
  }
  const calls = codexToolCalls(transcript).length;
  return { inputTokens: sawTurn ? input : null, outputTokens: sawTurn ? output : null, costUsd: null, model: null, turns: sawTurn ? calls : null };
}

/** dsh（DeepSeek Harness）要关的插件：命令行、文件、搜索、网页、技能、说明文件、子代理、工作流、待办、目标、计划模式，以及额外调模型起标题 */
const DSH_DISABLED = [
  'tool-bash', 'tool-pwsh', 'tool-jobs', 'tool-fs', 'tool-fs-search', 'agent-instructions', 'skill-filesystem', 'tool-skill',
  'tool-subagent', 'tool-subagent-fork', 'tool-subagent-control', 'tool-subagent-list-agents', 'tool-workflow', 'tool-todo',
  'tool-goal', 'tool-ralph', 'tool-web', 'web-search-deepseek', 'web-fetch-http', 'plan-mode', 'session-title-llm',
];

/**
 * dsh 工作区 patch（叠加在 headless profile 之上，按 id 整条替换 config）：内置工具全关，只插入 arena MCP；
 * 会话日志不压缩、写到工作区，运行器结束后从里面读工具调用和用量。写成 JSON（YAML 的子集）
 */
export function dshPatch(o: { mcp: { command: string; args: string[]; env: Record<string, string> }; model: string; effort?: string; sessionsRoot: string }): object[] {
  return [
    ...DSH_DISABLED.map(id => ({ id, disabled: true })),
    { id: 'session-persistence-jsonl', config: { root: o.sessionsRoot, compression: 'none' } },
    { id: 'agent-default-model', config: { provider: 'deepseek-official', model: o.model } },
    ...(o.effort ? [{ id: 'llm-deepseek', config: { reasoningEffort: o.effort } }] : []),
    { insert: [{ id: 'mcp-arena', name: '@deepseek-ai/dsh-mcp-client', config: { serverName: 'arena', transport: 'stdio', command: o.mcp.command, args: o.mcp.args, env: o.mcp.env } }] },
  ];
}

type DshEvent = { type?: unknown; data?: { name?: unknown; usage?: Record<string, unknown>; header?: { config?: { model?: unknown } } } };

/** dsh 会话日志：工具调用是 tool/call 事件的 data.name（MCP 工具形如 mcp__arena__arena_spar） */
function dshToolCalls(transcript: string): string[] {
  return (parseJsonLines(transcript) as DshEvent[])
    .filter(e => e.type === 'tool/call' && typeof e.data?.name === 'string')
    .map(e => e.data!.name as string);
}

/** dsh 的用量：每步 assistant/message 带 usage；inputTokens 已不含缓存命中，outputTokens 含推理。按 token 计费但不报美元 */
function dshUsage(transcript: string): Usage {
  let input = 0, output = 0, steps = 0;
  let model: string | null = null;
  for (const e of parseJsonLines(transcript) as DshEvent[]) {
    if (e.type === 'request/header' && typeof e.data?.header?.config?.model === 'string') model = e.data.header.config.model;
    if (e.type !== 'assistant/message' || !e.data?.usage) continue;
    steps++;
    input += num(e.data.usage.inputTokens) ?? 0;
    output += num(e.data.usage.outputTokens) ?? 0;
  }
  return { inputTokens: steps ? input : null, outputTokens: steps ? output : null, costUsd: null, model, turns: steps || null };
}

export const HOSTS: Record<AutoHostId, HostSpec> = {
  claude: {
    id: 'claude',
    command: 'claude',
    stdinPrompt: true,
    args: o => [
      '-p',
      '--mcp-config', o.mcpConfig,
      '--strict-mcp-config',
      '--tools', '',
      '--allowedTools', 'mcp__arena__*',
      '--disallowedTools', CLAUDE_DISALLOWED,
      '--disable-slash-commands',
      '--output-format', 'stream-json',
      '--verbose',
      '--max-turns', String(o.maxTurns),
      '--no-session-persistence',
      '--permission-mode', 'bypassPermissions',
      // 不读 ~/.claude/settings.json：其中的 env 会把 API 改指向别的服务（实测指到 OpenCode Go，--model 给的 Claude 模型 400），钩子等也会混入；用 CLI 自己的登录
      '--setting-sources', 'project,local',
      ...(o.model ? ['--model', o.model] : []),
      ...(o.effort ? ['--effort', o.effort] : []),
    ],
    parseUsage: extractUsage,
    toolCalls: collectToolCalls,
  },
  grok: {
    id: 'grok',
    command: 'grok',
    args: o => [
      '--prompt-file', o.promptFile,
      '--cwd', o.ws,
      '--tools', 'search_tool,use_tool',
      '--disallowed-tools', GROK_DISALLOWED,
      '--allow', 'arena__*',
      '--disable-web-search',
      '--no-subagents',
      '--no-memory',
      '--output-format', 'streaming-json',
      '--max-turns', String(o.maxTurns),
      '--permission-mode', 'bypassPermissions',
      ...(o.model ? ['--model', o.model] : []),
      ...(o.effort ? ['--reasoning-effort', o.effort] : []),
    ],
    parseUsage: extractUsage,
    toolCalls: collectToolCalls,
  },
  opencode: {
    id: 'opencode',
    command: 'opencode',
    // 消息必须紧跟 run：-f 是数组参数，放在它后面的消息会被当成文件名。标准输入不给（run 在非终端标准输入上会一直等待读入）
    args: o => [
      'run', '按附件里的任务说明完成任务：先读 SKILL.md 的流程，只用 arena 工具，最后报名并总结。',
      '--format', 'json', '--pure',
      ...(o.model ? ['-m', o.model] : []),
      ...(o.effort ? ['--variant', o.effort] : []),
      '--dir', o.ws,
      '-f', o.promptFile,
    ],
    parseUsage: opencodeUsage,
    toolCalls: opencodeToolCalls,
  },
  codex: {
    id: 'codex',
    command: 'codex',
    stdinPrompt: true,
    args: o => {
      const c = (k: string, v: string) => ['-c', `${k}=${v}`];
      const skills = o.skillPaths ?? [];
      const mcp = o.mcp;
      return [
        'exec', '--json', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules',
        '-s', 'read-only', '-C', o.ws,
        ...(o.model ? ['-m', o.model] : []),
        ...(o.effort ? c('model_reasoning_effort', tomlStr(o.effort)) : []),
        ...CODEX_DISABLED_FEATURES.flatMap(f => ['--disable', f]),
        ...c('web_search', '"disabled"'),
        ...c('approval_policy', '"never"'),
        ...c('skills.bundled.enabled', 'false'),
        ...(skills.length ? c('skills.config', `[${skills.map(p => `{ path = ${tomlStr(p)}, enabled = false }`).join(', ')}]`) : []),
        ...(mcp ? [
          ...c('mcp_servers.arena.command', tomlStr(mcp.command)),
          ...c('mcp_servers.arena.args', `[${mcp.args.map(tomlStr).join(', ')}]`),
          ...c('mcp_servers.arena.env', `{ ${Object.entries(mcp.env).map(([k, v]) => `${k} = ${tomlStr(v)}`).join(', ')} }`),
          ...c('mcp_servers.arena.startup_timeout_sec', '60'),
          ...c('mcp_servers.arena.default_tools_approval_mode', '"approve"'),
        ] : []),
        '-',
      ];
    },
    parseUsage: codexUsage,
    toolCalls: codexToolCalls,
  },
  dsh: {
    id: 'dsh',
    command: 'dsh',
    // headless 没有步数上限，靠墙钟；patch 由运行器写进工作区
    args: o => ['--profile', 'headless', '--patch', join(o.ws, '.arena', 'dsh.patch.yml'), o.prompt ?? ''],
    parseUsage: dshUsage,
    toolCalls: dshToolCalls,
  },
};
