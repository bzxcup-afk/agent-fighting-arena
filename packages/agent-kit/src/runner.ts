import { execFileSync, spawn, spawnSync, type ChildProcess, type SpawnOptions } from 'node:child_process';
import type { RulesId } from '@arena/sim';
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve, win32 } from 'node:path';
import { skeletonEnv } from '@arena/bake/blender';
import { writeAcceptanceFiles } from './acceptance';
import { KitError } from './errors';
import { assertImageFresh } from './image-fingerprint';
import { codexSkillPaths, dshPatch, HOSTS, opencodeConfig, type HostId, type Usage } from './hosts';
import type { Submission } from './submit';
import { DEFAULT_LIMITS, initWorkspace } from './workspace';

const REPO = resolve(import.meta.dirname, '../../..');

export interface AttemptResult {
  host: string;
  model: string | null;
  workspace: string;
  status: 'submitted' | 'not_submitted' | 'timeout' | 'host_error';
  exitCode: number | null;
  startedAt: number;
  endedAt: number;
  usage: Usage;
  nonArenaToolCalls: string[];
  submission: Submission | null;
  /** 这次尝试用的练习池；没配池时没有这个键 */
  practice?: { id: string; hash: string; kind: 'fighter' | 'brain' };
  /** 这次尝试用的骨架版本（旧记录没有这个键，按 arena-humanoid-1） */
  skeleton?: 'arena-humanoid-1' | 'arena-humanoid-2';
  /** 手动宿主（antigravity）：内置工具无法关闭、没有对话记录和用量，nonArenaToolCalls 无从核对 */
  manual?: true;
}

export interface RunAttemptOpts {
  host: HostId;
  task: string;
  outRoot: string;
  attempt: number;
  model?: string;
  effort?: string;
  maxTurns?: number;
  wallMs?: number;
  /** 对练限额（缺省 50） */
  spar?: number;
  /** 只写 AI 的题：公共角色 id */
  ai?: { fighter: string };
  /** 练习池目录（`eval/practice/<id>`）；缺省 = 没有池 */
  practice?: { dir: string };
  /** 工作区的规则版本（对练、报名冒烟）；缺省为最新规则 */
  rules?: RulesId;
  /** 工作区校验、构建、报名用的平衡版本（战役固定；缺省为当前生效版本） */
  balance?: string;
  command?: string;
  spawn?: (cmd: string, args: string[], opts: SpawnOptions) => ChildProcess;
  /** 开跑前核对构建镜像（测试注入）；缺省：真宿主（没注入 spawn）时核对镜像指纹与当前 packages/ 一致 */
  checkImage?: () => void;
  /** codex：要扫描并逐个关掉的用户技能目录；缺省 ~/.codex/skills、~/.agents/skills */
  codexSkillDirs?: string[];
  /** 手动宿主的等待参数（测试注入）：轮询间隔、说明输出、每次轮询前的回调 */
  manual?: { pollMs?: number; log?: (s: string) => void; onWait?: (ws: string) => void };
}

/** 手动宿主在工作区里放的放弃标记：模型中途停了、不打算报名时建这个文件，运行器就不再等墙钟 */
export const MANUAL_STOP = 'manual-stop';

/** Antigravity 的工作区级 MCP 配置（`.agents/mcp_config.json`）：图形界面程序不一定继承命令行的 PATH，node 用绝对路径 */
export function antigravityMcpConfig(a: { args: string[]; env: Record<string, string> }, node = process.execPath): object {
  return { mcpServers: { arena: { command: node, args: a.args, env: a.env } } };
}

function killTree(pid: number): void {
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', timeout: 10_000, windowsHide: true });
    } catch { /* 进程可能已退出 */ }
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try { process.kill(pid, 'SIGKILL'); } catch { /* 忽略 */ }
  }
}

/**
 * 宿主 CLI 的环境：去掉调用方（例如正在运行的 Claude Code / 桌面会话）的会话变量与凭据。
 * 否则 claude CLI 会用调用方的 ANTHROPIC_* 覆盖它自己的配置（实测 401），会话令牌也不该交给参评的宿主。
 */
// OPENCODE_*：调用方的 OPENCODE_CONFIG / _CONTENT / _CONFIG_DIR 等会把别的配置、说明注入 opencode 宿主；运行器需要的开关另行设置
// DSH_*：调用方的 DSH_HOME / DSH_PERMISSION_MODE / DSH_TOOLS_MODE 会改 dsh 宿主的数据目录、权限与工具呈现
const INHERITED_SESSION_VAR = /^(ANTHROPIC_|CLAUDE_CODE_|CLAUDE_AGENT_SDK_|CLAUDECODE$|CLAUDE_PID$|CLAUDE_EFFORT$|CLAUDE_PREVIEW_|OPENCODE_|DSH_)/;
export function hostEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !INHERITED_SESSION_VAR.test(k)));
}

/**
 * 各宿主的进程级开关（只作用于本次子进程，不写任何全局配置）。
 * grok：评测工作区在仓库外、不在信任列表里，grok 不会启动工作区 .grok/config.toml 里的 arena MCP（p3d-mirror 首跑三次全因此空跑）；
 * GROK_FOLDER_TRUST=0 取消信任门（工作区里只有组织方写的文件）。同时关掉对 ~/.claude、~/.cursor 的兼容扫描（技能、规则、说明、MCP、钩子）。
 */
export function hostSwitches(host: RunAttemptOpts['host'], ws?: string): Record<string, string> {
  // dsh：数据目录放进工作区（不读 ~/.dsh 里的全局 AGENTS.md、技能与设置，会话日志也留在工作区）；遥测默认会上传会话，关掉
  if (host === 'dsh') return { DSH_HOME: dshHome(ws ?? '.'), DSH_TELEMETRY_MODE: 'DISABLED' };
  // opencode 默认单次输出上限 32000（含推理）：MiMo high 一次思考用满后回复被截断（length、无工具调用），opencode 当正常结束退出。
  // 放到 131072；opencode 取它与模型自身输出上限的较小值
  if (host === 'opencode') return { OPENCODE_DISABLE_CLAUDE_CODE: '1', OPENCODE_EXPERIMENTAL_OUTPUT_TOKEN_MAX: '131072' };
  if (host === 'grok') {
    const env: Record<string, string> = { GROK_FOLDER_TRUST: '0' };
    for (const v of ['CLAUDE', 'CURSOR']) for (const c of ['AGENTS', 'HOOKS', 'MCPS', 'RULES', 'SKILLS']) env[`GROK_${v}_${c}_ENABLED`] = 'false';
    return env;
  }
  return {};
}

const dshHome = (ws: string) => join(ws, '.arena', 'dsh-home');

/** dsh 写在隔离数据目录里的会话日志（纯文本 JSONL），按路径排序拼接 */
function dshSessionLogs(ws: string): string {
  const root = join(dshHome(ws), 'sessions');
  if (!existsSync(root)) return '';
  const files = (readdirSync(root, { recursive: true }) as string[])
    .filter(f => /session\.v\d+\.jsonl$/.test(f))
    .sort();
  return files.map(f => readFileSync(join(root, f), 'utf8')).join('');
}

/** npm 在 Windows 上生成的 .cmd 外壳：指向 .exe（claude 等）或用 node 跑 .js（codex） */
export function parseCmdShim(body: string, dir: string): { exe: string } | { js: string } | null {
  // 先找 .js：node 型外壳里还有 IF EXIST "%dp0%\node.exe"，那不是目标
  const js = body.match(/%dp0%\\([^\s"]+\.(?:c|m)?js)"/i);
  if (js?.[1]) return { js: win32.resolve(dir, js[1]) };
  const exe = body.match(/%dp0%\\([^\s"]+\.exe)/i);
  if (exe?.[1]) return { exe: win32.resolve(dir, exe[1]) };
  return null;
}

/** 解析成可直接 spawn 的程序 + 前置参数（spawn 不能直接跑 .cmd） */
function resolveHostCommand(cmd: string): { cmd: string; pre: string[] } {
  const res = spawnSync('where.exe', [cmd], { encoding: 'utf8', windowsHide: true });
  if (res.status !== 0 || !res.stdout) return { cmd, pre: [] };
  const lines = res.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const exe = lines.find(l => /\.exe$/i.test(l));
  if (exe) return { cmd: exe, pre: [] };
  const cmdFile = lines.find(l => /\.(cmd|bat)$/i.test(l));
  if (cmdFile && existsSync(cmdFile)) {
    const t = parseCmdShim(readFileSync(cmdFile, 'utf8'), dirname(cmdFile));
    if (t && 'exe' in t && existsSync(t.exe)) return { cmd: t.exe, pre: [] };
    if (t && 'js' in t && existsSync(t.js)) return { cmd: process.execPath, pre: [t.js] };
  }
  return { cmd, pre: [] };
}

function cleanupContainers(prefix: string): void {
  try {
    const out = execFileSync('docker', ['ps', '-a', '--filter', `name=${prefix}-`, '--format', '{{.Names}}'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5_000,
      windowsHide: true,
    });
    const names = out.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (names.length) {
      execFileSync('docker', ['rm', '-f', ...names], { stdio: 'ignore', timeout: 10_000, windowsHide: true });
    }
  } catch { /* Docker 未运行或无容器 */ }
}

export async function runAttempt(o: RunAttemptOpts): Promise<AttemptResult> {
  const wsDir = resolve(o.outRoot, `${o.host}-a${o.attempt}`);
  if (existsSync(wsDir)) {
    throw new KitError('bad_input', `工作区已存在（不覆盖旧尝试）：${wsDir}`);
  }
  // 模型调用的构建与预览都在镜像里跑：镜像旧了，模型就拿新文档、用旧工具（2026-12-03 ab2 战役的教训）
  const checkImage = o.checkImage ?? (o.spawn ? null : () => assertImageFresh(REPO));
  if (checkImage) {
    try { checkImage(); } catch (e) { throw new KitError('env', (e as Error).message); }
  }
  const wallMs = o.wallMs ?? DEFAULT_LIMITS.wallMs;
  const maxTurns = o.maxTurns ?? 300;
  const ws = initWorkspace(wsDir, { limits: { wallMs, ...(o.spar ? { spar: o.spar } : {}) }, ...(o.ai ? { ai: { fighter: o.ai.fighter, fightersRoot: join(REPO, 'fighters') } } : {}), ...(o.practice ? { practice: { dir: o.practice.dir } } : {}), ...(o.rules ? { rules: o.rules } : {}), ...(o.balance ? { balance: o.balance } : {}) });
  const runId = `arena-${o.host}-a${o.attempt}-${randomUUID().slice(0, 6)}`;
  const mcpEnv = {
    ARENA_BUILD_MODE: 'container',
    ARENA_SUBMIT_MODE: 'container',
    ARENA_BLENDER_MODE: 'container',
    ARENA_RUN_ID: runId,
  };
  writeAcceptanceFiles(ws.root, REPO, o.task, { ARENA_RUN_ID: runId }, { limits: ws.state().limits, balance: ws.balance(), ...(o.ai ? { ai: o.ai } : {}) });
  if (o.host === 'opencode') {
    // 组织方文件，与 .mcp.json 同类：模型没有任何文件读写工具，看不到也改不了
    const mcpCfg = JSON.parse(readFileSync(join(ws.root, '.mcp.json'), 'utf8')) as {
      mcpServers: { arena: { command: string; args: string[]; env?: Record<string, string> } };
    };
    const a = mcpCfg.mcpServers.arena;
    writeFileSync(join(ws.root, 'opencode.json'), JSON.stringify(opencodeConfig({ ws: ws.root, mcp: { command: a.command, args: a.args, env: { ...mcpEnv, ...a.env } }, maxTurns }), null, 2) + '\n');
  }
  if (o.host === 'grok') {
    const mcpCfg = JSON.parse(readFileSync(join(ws.root, '.mcp.json'), 'utf8')) as {
      mcpServers: { arena: { command: string; args: string[]; env?: Record<string, string> } };
    };
    const a = mcpCfg.mcpServers.arena;
    const envEntries = Object.entries({ ...mcpEnv, ...a.env }).map(([k, v]) => `${k} = ${JSON.stringify(v)}`);
    const toml = [
      '[mcp_servers.arena]',
      `command = ${JSON.stringify(a.command)}`,
      `args = [${a.args.map(x => JSON.stringify(x)).join(', ')}]`,
      'enabled = true',
      '',
      '[mcp_servers.arena.env]',
      ...envEntries,
      '',
    ].join('\n');
    mkdirSync(join(ws.root, '.grok'), { recursive: true });
    writeFileSync(join(ws.root, '.grok', 'config.toml'), toml);
  }

  // codex 不读 .mcp.json，arena MCP 只能经 -c 注入；用户技能会列进提示，逐个按路径关
  let codexMcp: { command: string; args: string[]; env: Record<string, string> } | undefined;
  if (o.host === 'codex') {
    const a = (JSON.parse(readFileSync(join(ws.root, '.mcp.json'), 'utf8')) as { mcpServers: { arena: { command: string; args: string[]; env?: Record<string, string> } } }).mcpServers.arena;
    codexMcp = { command: a.command, args: a.args, env: { ...mcpEnv, ...a.env } };
  }
  if (o.host === 'dsh') {
    // 组织方文件：模型没有文件工具，看不到也改不了
    const a = (JSON.parse(readFileSync(join(ws.root, '.mcp.json'), 'utf8')) as { mcpServers: { arena: { command: string; args: string[]; env?: Record<string, string> } } }).mcpServers.arena;
    const patch = dshPatch({ mcp: { command: a.command, args: a.args, env: { ...mcpEnv, ...a.env } }, model: o.model ?? 'deepseek-v4-pro', ...(o.effort ? { effort: o.effort } : {}), sessionsRoot: join(dshHome(ws.root), 'sessions') });
    writeFileSync(join(ws.root, '.arena', 'dsh.patch.yml'), JSON.stringify(patch, null, 2) + '\n');
  }
  const skillPaths = o.host === 'codex' ? codexSkillPaths(o.codexSkillDirs ?? [join(homedir(), '.codex', 'skills'), join(homedir(), '.agents', 'skills')]) : undefined;

  const promptPath = join(ws.root, '.arena', 'prompt.md');
  writeFileSync(promptPath, [
    readFileSync(join(ws.root, 'TASK.md'), 'utf8').trim(),
    '',
    '---',
    '',
    readFileSync(join(ws.root, 'SKILL.md'), 'utf8').trim(),
    '',
  ].join('\n'));

  if (o.host === 'antigravity') {
    const a = (JSON.parse(readFileSync(join(ws.root, '.mcp.json'), 'utf8')) as { mcpServers: { arena: { args: string[]; env?: Record<string, string> } } }).mcpServers.arena;
    mkdirSync(join(ws.root, '.agents'), { recursive: true });
    writeFileSync(join(ws.root, '.agents', 'mcp_config.json'), JSON.stringify(antigravityMcpConfig({ args: a.args, env: { ...mcpEnv, ...a.env } }), null, 2) + '\n');
    return runManual(o, ws, wallMs);
  }

  const spec = HOSTS[o.host];
  const rawCmd = o.command ?? spec.command;
  const resolved = !o.spawn && process.platform === 'win32' && !rawCmd.includes('/') && !rawCmd.includes('\\') && !/\.exe$/i.test(rawCmd)
    ? resolveHostCommand(rawCmd)
    : { cmd: rawCmd, pre: [] };
  const cmd = resolved.cmd;
  const args = [...resolved.pre, ...spec.args({
    ws: ws.root,
    mcpConfig: join(ws.root, '.mcp.json'),
    promptFile: promptPath,
    model: o.model,
    effort: o.effort,
    maxTurns,
    ...(codexMcp ? { mcp: codexMcp } : {}),
    ...(skillPaths ? { skillPaths } : {}),
    ...(o.host === 'dsh' ? { prompt: readFileSync(promptPath, 'utf8') } : {}),
  })];

  const transcriptPath = join(ws.root, '.arena', 'host-transcript.jsonl');
  const attemptPath = join(ws.root, '.arena', 'attempt.json');
  const startedAt = Date.now();
  let timedOut = false;

  const spawnFn = o.spawn ?? spawn;
  const exitCode = await new Promise<number | null>((ok, fail) => {
    const proc = spawnFn(cmd, args, {
      cwd: ws.root,
      env: { ...hostEnv(process.env), ...hostSwitches(o.host, ws.root) },
      stdio: [spec.stdinPrompt ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    });
    if (spec.stdinPrompt) {
      proc.stdin?.end(readFileSync(promptPath, 'utf8'));
    }
    proc.stdout?.on('data', d => appendFileSync(transcriptPath, d));
    proc.stderr?.on('data', d => appendFileSync(join(ws.root, '.arena', 'host-stderr.log'), d));
    const timer = setTimeout(() => {
      timedOut = true;
      if (proc.pid) killTree(proc.pid);
      cleanupContainers(runId);
    }, wallMs);
    proc.on('error', e => {
      clearTimeout(timer);
      fail(new KitError('env', `宿主进程启动失败（${cmd}）：${e.message}`));
    });
    proc.on('close', code => {
      clearTimeout(timer);
      ok(code);
    });
  });

  cleanupContainers(runId);
  // dsh 的标准输出只有最终回答：工具调用和用量在会话日志里，接到对话记录后面
  if (o.host === 'dsh') {
    const logs = dshSessionLogs(ws.root);
    if (logs) appendFileSync(transcriptPath, '\n' + logs);
  }
  const endedAt = Date.now();
  const transcript = existsSync(transcriptPath) ? readFileSync(transcriptPath, 'utf8') : '';
  const usage = spec.parseUsage(transcript);
  const isAllowedCall = (name: string) =>
    name.startsWith('mcp__arena__') || name.startsWith('arena__') || (o.host === 'grok' && name === 'search_tool') || (o.host === 'opencode' && /^arena_(arena|blender)_/.test(name));
  const nonArenaToolCalls = spec.toolCalls(transcript).filter(name => !isAllowedCall(name));
  const submission = ws.state().submitted;
  const status: AttemptResult['status'] = timedOut
    ? 'timeout'
    : submission
      ? 'submitted'
      : exitCode !== 0
        ? 'host_error'
        : 'not_submitted';

  const result: AttemptResult = {
    host: o.host,
    model: usage.model ?? o.model ?? null,
    workspace: ws.root,
    status,
    exitCode,
    startedAt,
    endedAt,
    usage,
    nonArenaToolCalls,
    submission,
    ...(ws.state().practice ? { practice: { id: ws.state().practice!.id, hash: ws.state().practice!.hash, kind: ws.state().practice!.kind } } : {}),
    skeleton: attemptSkeleton(),
  };
  writeFileSync(attemptPath, JSON.stringify(result, null, 2));
  return result;
}

/** 本次尝试生效的骨架版本（没设环境变量 = v1），记进 attempt.json 供续跑一致性检查 */
const attemptSkeleton = (): AttemptResult['skeleton'] => (skeletonEnv().ARENA_SKELETON ?? 'arena-humanoid-1') as AttemptResult['skeleton'];

/** 手动宿主：不启动进程。打印操作说明，然后等到报名、放弃标记或墙钟用完，再写 attempt.json */
async function runManual(o: RunAttemptOpts, ws: ReturnType<typeof initWorkspace>, wallMs: number): Promise<AttemptResult> {
  const log = o.manual?.log ?? ((s: string) => console.log(s));
  const pollMs = o.manual?.pollMs ?? 10_000;
  const stopFile = join(ws.root, '.arena', MANUAL_STOP);
  log([
    '',
    `== 手动宿主 ${o.host}${o.model ? `（${o.model}）` : ''}：工作区已就绪，墙钟已开始（${Math.round(wallMs / 60_000)} 分钟）`,
    `1. 在 Antigravity 里打开文件夹：${ws.root}`,
    '   （arena MCP 已写在工作区的 .agents/mcp_config.json；确认 MCP Servers 里出现 arena）',
    `2. 新开对话，选模型${o.model ? ` ${o.model}` : ''}，输入：按 TASK.md 完成任务`,
    '3. 中途需要回复时只说"继续"；不要给任何提示或建议',
    `4. 模型报名后这里自动结束；中途放弃就新建文件 ${stopFile}`,
    '',
  ].join('\n'));
  const startedAt = Date.now();
  let status: AttemptResult['status'];
  for (;;) {
    o.manual?.onWait?.(ws.root);
    if (ws.state().submitted) { status = 'submitted'; break; }
    if (existsSync(stopFile)) { status = 'not_submitted'; break; }
    if (ws.status().remainingMs <= 0) { status = 'timeout'; break; }
    await new Promise(r => setTimeout(r, pollMs));
  }
  const result: AttemptResult = {
    host: o.host,
    model: o.model ?? null,
    workspace: ws.root,
    status,
    exitCode: null,
    startedAt,
    endedAt: Date.now(),
    usage: { inputTokens: null, outputTokens: null, costUsd: null, model: null, turns: null },
    nonArenaToolCalls: [],
    submission: ws.state().submitted,
    ...(ws.state().practice ? { practice: { id: ws.state().practice!.id, hash: ws.state().practice!.hash, kind: ws.state().practice!.kind } } : {}),
    skeleton: attemptSkeleton(),
    manual: true,
  };
  writeFileSync(join(ws.root, '.arena', 'attempt.json'), JSON.stringify(result, null, 2));
  return result;
}
