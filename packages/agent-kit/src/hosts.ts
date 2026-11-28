import { existsSync, readFileSync } from 'node:fs';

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
  id: 'claude' | 'grok';
  command: string;
  args(o: HostArgs): string[];
  parseUsage(transcript: string): Usage;
  toolCalls(transcript: string): string[];
}

const CLAUDE_DISALLOWED = [
  'Bash', 'PowerShell', 'Edit', 'Write', 'Read', 'Glob', 'Grep',
  'WebFetch', 'WebSearch', 'NotebookEdit', 'Task', 'Agent',
].join(',');

const GROK_DISALLOWED = [
  'Bash', 'Edit', 'Write', 'Read', 'Glob', 'Grep',
  'WebFetch', 'WebSearch', 'NotebookEdit', 'Task',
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
    if ((obj.type === 'tool_use' || obj.type === 'tool_call') && typeof obj.name === 'string') {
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

export const HOSTS: Record<'claude' | 'grok', HostSpec> = {
  claude: {
    id: 'claude',
    command: 'claude',
    args: o => [
      '-p', existsSync(o.promptFile) ? readFileSync(o.promptFile, 'utf8') : `按 ${o.promptFile} 完成任务`,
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
      '-p',
      '--prompt-file', o.promptFile,
      '--cwd', o.ws,
      '--tools', '',
      '--disallowed-tools', GROK_DISALLOWED,
      '--allow', 'mcp__arena__*',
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
};
