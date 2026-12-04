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
}

export interface HostSpec {
  id: 'claude' | 'grok' | 'opencode';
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

export const HOSTS: Record<'claude' | 'grok' | 'opencode', HostSpec> = {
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
};
