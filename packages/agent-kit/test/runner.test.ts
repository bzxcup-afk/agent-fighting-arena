import { describe, it, expect, afterEach } from 'vitest';
import { spawn, type SpawnOptions } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, win32 } from 'node:path';
import { hostEnv, parseCmdShim, runAttempt } from '../src/runner';
import { writePool } from './fixtures';

describe('hostEnv', () => {
  it('去掉调用方的 OPENCODE_* 变量（否则可以把别的配置、说明注入参赛宿主）', () => {
    const e = hostEnv({ PATH: 'p', OPENCODE_CONFIG: 'x', OPENCODE_CONFIG_CONTENT: '{}', OPENCODE_CONFIG_DIR: 'd' });
    expect(e).toEqual({ PATH: 'p' });
  });
});

describe('parseCmdShim（Windows 的 npm .cmd 外壳）', () => {
  it('指向 .exe 的外壳：直接用 exe', () => {
    expect(parseCmdShim(String.raw`"%dp0%\node_modules\x\bin\tool.exe" %*`, 'C:/n')).toEqual({ exe: win32.resolve('C:/n', 'node_modules/x/bin/tool.exe') });
  });
  it('node + .js 的外壳（如 codex）：用 node 跑 js', () => {
    // 真实外壳前面还有 IF EXIST "%dp0%\node.exe"：不能把 node.exe 当成目标
    const body = String.raw`IF EXIST "%dp0%\node.exe" (
  SET "_prog=%dp0%\node.exe"
)
endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\node_modules\@openai\codex\bin\codex.js" %*`;
    expect(parseCmdShim(body, 'C:/n')).toEqual({ js: win32.resolve('C:/n', 'node_modules/@openai/codex/bin/codex.js') });
  });
  it('认不出：null', () => { expect(parseCmdShim('@echo off', 'C:/n')).toBeNull(); });
});

const FAKE = resolve(import.meta.dirname, 'fake-host.mjs');
const fakeSpawn = (cmd: string, args: string[], opts: SpawnOptions) => spawn(process.execPath, [FAKE, ...args], opts);

afterEach(() => {
  for (const k of ['FAKE_HOST_MODE', 'FAKE_HOST_CHILD_PID']) delete process.env[k];
});

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

describe('runAttempt（假宿主）', () => {
  it('ok：写 attempt.json、统计 usage、nonArenaToolCalls 为空、.mcp.json 含 ARENA_RUN_ID', async () => {
    const outRoot = mkdtempSync(join(tmpdir(), 'run-ok-'));
    process.env.FAKE_HOST_MODE = 'ok';
    const r = await runAttempt({ host: 'claude', task: '测试题目', outRoot, attempt: 1, spawn: fakeSpawn });
    expect(r.status).toBe('not_submitted');
    expect(r.usage).toMatchObject({ inputTokens: 100, outputTokens: 50, costUsd: 0.12, model: 'fake-model', turns: 3 });
    expect(r.nonArenaToolCalls).toEqual([]);
    expect(existsSync(join(r.workspace, '.arena', 'attempt.json'))).toBe(true);
    const mcp = JSON.parse(readFileSync(join(r.workspace, '.mcp.json'), 'utf8'));
    expect(mcp.mcpServers.arena.env.ARENA_RUN_ID).toMatch(/^arena-claude-a1-/);
  });

  it('宿主进程不继承调用方的 Claude / Anthropic 会话变量（否则会覆盖宿主自己的配置与凭据）', async () => {
    const outRoot = mkdtempSync(join(tmpdir(), 'run-env-'));
    process.env.FAKE_HOST_MODE = 'ok';
    const keys = ['ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_AGENT_SDK_VERSION'];
    const saved = keys.map(k => [k, process.env[k]] as const);
    for (const k of keys) process.env[k] = 'from-parent';
    process.env.ARENA_KEEP_ME = 'kept';
    let seen: NodeJS.ProcessEnv | undefined;
    try {
      await runAttempt({ host: 'claude', task: '测试题目', outRoot, attempt: 1, spawn: (c, a, o) => { seen = o.env; return fakeSpawn(c, a, o); } });
    } finally {
      for (const [k, v] of saved) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
      delete process.env.ARENA_KEEP_ME;
    }
    expect(seen).toBeDefined();
    for (const k of keys) expect(seen![k], k).toBeUndefined();
    expect(seen!.ARENA_KEEP_ME).toBe('kept');
  });

  it('bash：捕获非 arena 工具调用', async () => {
    const outRoot = mkdtempSync(join(tmpdir(), 'run-bash-'));
    process.env.FAKE_HOST_MODE = 'bash';
    const r = await runAttempt({ host: 'grok', task: '测试题目', outRoot, attempt: 1, spawn: fakeSpawn });
    expect(r.nonArenaToolCalls).toEqual(['Bash']);
    const toml = readFileSync(join(r.workspace, '.grok', 'config.toml'), 'utf8');
    expect(toml).toContain('[mcp_servers.arena]');
    expect(toml).toContain('ARENA_RUN_ID = "arena-grok-a1-');
  });

  it('hang：到墙钟后 status=timeout，假宿主及其子进程树都已结束', async () => {
    const outRoot = mkdtempSync(join(tmpdir(), 'run-hang-'));
    const pidFile = join(outRoot, 'child.pid');
    process.env.FAKE_HOST_MODE = 'hang';
    process.env.FAKE_HOST_CHILD_PID = pidFile;
    const r = await runAttempt({ host: 'claude', task: '测试题目', outRoot, attempt: 1, wallMs: 800, spawn: fakeSpawn });
    expect(r.status).toBe('timeout');
    if (existsSync(pidFile)) {
      const childPid = Number(readFileSync(pidFile, 'utf8'));
      expect(alive(childPid)).toBe(false);
    }
  }, 20_000);

  it('crash：status=host_error，exitCode=2', async () => {
    const outRoot = mkdtempSync(join(tmpdir(), 'run-crash-'));
    process.env.FAKE_HOST_MODE = 'crash';
    const r = await runAttempt({ host: 'claude', task: '测试题目', outRoot, attempt: 1, spawn: fakeSpawn });
    expect(r.status).toBe('host_error');
    expect(r.exitCode).toBe(2);
  });

  it('已存在同名工作区：拒绝覆盖', async () => {
    const outRoot = mkdtempSync(join(tmpdir(), 'run-dup-'));
    process.env.FAKE_HOST_MODE = 'ok';
    await runAttempt({ host: 'claude', task: '题目', outRoot, attempt: 1, spawn: fakeSpawn });
    await expect(runAttempt({ host: 'claude', task: '题目', outRoot, attempt: 1, spawn: fakeSpawn })).rejects.toMatchObject({ code: 'bad_input' });
  });
});

describe('runAttempt：opencode 宿主', () => {
  it('写 opencode.json（只开 arena 工具、MCP 带 ARENA_RUN_ID）；关掉 Claude Code 兼容；不给标准输入；arena_arena_* 不算越界', async () => {
    const outRoot = mkdtempSync(join(tmpdir(), 'run-oc-'));
    let seen: SpawnOptions | null = null;
    const lines = [
      { type: 'tool_use', part: { tool: 'arena_arena_status' } },
      { type: 'tool_use', part: { tool: 'bash' } },
      { type: 'step_finish', part: { tokens: { input: 10, output: 2, reasoning: 1 }, cost: 0.001 } },
    ].map(x => JSON.stringify(x)).join('\n');
    const ocSpawn = (_cmd: string, _args: string[], opts: SpawnOptions) => {
      seen = opts;
      return spawn(process.execPath, ['-e', `process.stdout.write(${JSON.stringify(lines + '\n')})`], opts);
    };
    const r = await runAttempt({ host: 'opencode', task: '测试题目', outRoot, attempt: 1, model: 'opencode-go/deepseek-v4.1-flash', spawn: ocSpawn });
    const cfg = JSON.parse(readFileSync(join(r.workspace, 'opencode.json'), 'utf8'));
    expect(cfg.tools).toEqual({ '*': false, 'arena_*': true });
    expect(cfg.mcp.arena.command.join(' ')).toMatch(/tsx.*cli\.mjs .*agent-kit.*cli\.ts mcp --workspace/);
    expect(cfg.mcp.arena.environment.ARENA_RUN_ID).toMatch(/^arena-opencode-a1-/);
    expect(seen!.env!.OPENCODE_DISABLE_CLAUDE_CODE).toBe('1');
    // 默认单次输出上限 32000：长思考会被截断（结束原因 length、无工具调用），opencode 当正常结束退出
    expect(seen!.env!.OPENCODE_EXPERIMENTAL_OUTPUT_TOKEN_MAX).toBe('131072');
    expect((seen!.stdio as unknown[])[0]).toBe('ignore');
    expect(r.nonArenaToolCalls).toEqual(['bash']);
    expect(r.usage).toMatchObject({ inputTokens: 10, outputTokens: 3, costUsd: 0.001, turns: 1 });
  });
});

describe('runAttempt：dsh 宿主', () => {
  it('写 .arena/dsh.patch.yml；DSH_HOME 指向工作区、遥测关、调用方的 DSH_* 不继承；任务正文作参数；用量与工具调用取自会话日志', async () => {
    const outRoot = mkdtempSync(join(tmpdir(), 'run-dsh-'));
    let seen: { args: string[]; opts: SpawnOptions } | null = null;
    process.env.DSH_PERMISSION_MODE = 'danger-full-access';
    const session = [
      { type: 'request/header', data: { header: { config: { provider: 'deepseek-official', model: 'deepseek-v4-pro' }, tools: [] } } },
      { type: 'tool/call', data: { name: 'mcp__arena__arena_status' } },
      { type: 'tool/call', data: { name: 'pwsh' } },
      { type: 'assistant/message', data: { usage: { inputTokens: 10, outputTokens: 3, cacheReadTokens: 5 } } },
    ].map(x => JSON.stringify(x)).join('\n') + '\n';
    const sp = (_cmd: string, args: string[], opts: SpawnOptions) => {
      seen = { args, opts };
      const dir = join(String(opts.env!.DSH_HOME), 'sessions', '--W--', 'session-1');
      const script = `const fs=require('fs');fs.mkdirSync(${JSON.stringify(dir)},{recursive:true});fs.writeFileSync(${JSON.stringify(join(dir, 'session.v3.jsonl'))},${JSON.stringify(session)});process.stdout.write('done')`;
      return spawn(process.execPath, ['-e', script], opts);
    };
    try {
      const r = await runAttempt({ host: 'dsh', task: '测试题目', outRoot, attempt: 1, model: 'deepseek-v4-pro', effort: 'max', spawn: sp });
      const patch = readFileSync(join(r.workspace, '.arena', 'dsh.patch.yml'), 'utf8');
      const entries = JSON.parse(patch);
      expect(entries.find((e: { insert?: unknown }) => e.insert).insert[0].config.env.ARENA_RUN_ID).toMatch(/^arena-dsh-a1-/);
      expect(entries.find((e: { id?: string }) => e.id === 'session-persistence-jsonl').config.root).toBe(join(r.workspace, '.arena', 'dsh-home', 'sessions'));
      expect(seen!.opts.env!.DSH_HOME).toBe(join(r.workspace, '.arena', 'dsh-home'));
      expect(seen!.opts.env!.DSH_TELEMETRY_MODE).toBe('DISABLED');
      expect(seen!.opts.env!.DSH_PERMISSION_MODE).toBeUndefined();
      expect((seen!.opts.stdio as unknown[])[0]).toBe('ignore');
      expect(seen!.args.slice(-5, -1)).toEqual(['--profile', 'headless', '--patch', join(r.workspace, '.arena', 'dsh.patch.yml')]);
      expect(seen!.args.at(-1)).toContain('测试题目');
      expect(r.nonArenaToolCalls).toEqual(['pwsh']);
      expect(r.usage).toEqual({ inputTokens: 10, outputTokens: 3, costUsd: null, model: 'deepseek-v4-pro', turns: 1 });
      expect(r.model).toBe('deepseek-v4-pro');
      expect(readFileSync(join(r.workspace, '.arena', 'host-transcript.jsonl'), 'utf8')).toContain('mcp__arena__arena_status');
    } finally {
      delete process.env.DSH_PERMISSION_MODE;
    }
  });
});

describe('runAttempt：codex 宿主', () => {
  it('arena MCP 经 -c 注入（带 ARENA_RUN_ID 与容器模式）；用户技能按路径逐个关；提示走标准输入；arena__* 不算越界，命令执行算', async () => {
    const outRoot = mkdtempSync(join(tmpdir(), 'run-cx-'));
    const skills = mkdtempSync(join(tmpdir(), 'cx-skills-'));
    mkdirSync(join(skills, 'vid'), { recursive: true });
    writeFileSync(join(skills, 'vid', 'SKILL.md'), '#');
    let seenArgs: string[] = [];
    let seen: SpawnOptions | null = null;
    const lines = [
      { type: 'item.completed', item: { type: 'mcp_tool_call', server: 'arena', tool: 'arena_status' } },
      { type: 'item.completed', item: { type: 'command_execution', command: 'ls' } },
      { type: 'turn.completed', usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 7 } },
    ].map(x => JSON.stringify(x)).join('\n');
    const cxSpawn = (_cmd: string, args: string[], opts: SpawnOptions) => {
      seenArgs = args; seen = opts;
      return spawn(process.execPath, ['-e', `process.stdin.resume();process.stdin.on('end',()=>process.stdout.write(${JSON.stringify(lines + '\n')}))`], opts);
    };
    const r = await runAttempt({ host: 'codex', task: '测试题目', outRoot, attempt: 1, model: 'gpt-6.2-astra', effort: 'xhigh', spawn: cxSpawn, codexSkillDirs: [skills] });
    const a = seenArgs.join(' ');
    expect(a).toMatch(/mcp_servers\.arena\.args=\[.*cli\.ts", "mcp", "--workspace"/);
    expect(a).toMatch(/mcp_servers\.arena\.env=\{ .*ARENA_RUN_ID = "arena-codex-a1-/);
    expect(a).toContain('ARENA_BUILD_MODE = "container"');
    expect(a).toContain('/vid/SKILL.md", enabled = false');
    expect((seen!.stdio as unknown[])[0]).toBe('pipe');
    expect(r.nonArenaToolCalls).toEqual(['codex:command_execution']);
    expect(r.usage).toMatchObject({ inputTokens: 60, outputTokens: 7, costUsd: null, turns: 2 });
    expect(r.model).toBe('gpt-6.2-astra');
  });
});

describe('runAttempt：arena 工具名的越界判定', () => {
  const run = async (host: 'opencode' | 'grok', tools: string[]) => {
    const outRoot = mkdtempSync(join(tmpdir(), 'run-names-'));
    const lines = tools.map(t => JSON.stringify(host === 'opencode' ? { type: 'tool_use', part: { tool: t } } : { type: 'tool_use', name: t })).join('\n');
    const sp = (_c: string, _a: string[], opts: SpawnOptions) => spawn(process.execPath, ['-e', `process.stdout.write(${JSON.stringify(lines + '\n')})`], opts);
    return runAttempt({ host, task: '题目', outRoot, attempt: 1, model: 'm', spawn: sp });
  };
  it('opencode：arena_blender_exec / arena_blender_view 是 arena 的常驻 Blender 工具，不算越界；bash 仍算', async () => {
    const r = await run('opencode', ['arena_blender_exec', 'arena_blender_view', 'arena_arena_status', 'bash']);
    expect(r.nonArenaToolCalls).toEqual(['bash']);
  });
});

describe('runAttempt：grok 宿主的环境', () => {
  it('评测工作区不在信任列表里：用 GROK_FOLDER_TRUST=0 让工作区的 arena MCP 能启动；关掉 Claude / Cursor 兼容扫描；不写全局配置', async () => {
    const outRoot = mkdtempSync(join(tmpdir(), 'run-gk-'));
    let seen: SpawnOptions | null = null;
    const gkSpawn = (_cmd: string, _args: string[], opts: SpawnOptions) => {
      seen = opts;
      return spawn(process.execPath, ['-e', ''], opts);
    };
    await runAttempt({ host: 'grok', task: '测试题目', outRoot, attempt: 1, spawn: gkSpawn });
    const env = seen!.env!;
    expect(env.GROK_FOLDER_TRUST).toBe('0');
    for (const v of ['CLAUDE', 'CURSOR']) for (const c of ['AGENTS', 'HOOKS', 'MCPS', 'RULES', 'SKILLS']) expect(env[`GROK_${v}_${c}_ENABLED`]).toBe('false');
    expect(env.OPENCODE_DISABLE_CLAUDE_CODE).toBeUndefined();
  });
  it('其他宿主不带 grok 的开关', async () => {
    const outRoot = mkdtempSync(join(tmpdir(), 'run-gk2-'));
    let seen: SpawnOptions | null = null;
    const sp = (_cmd: string, _args: string[], opts: SpawnOptions) => { seen = opts; return spawn(process.execPath, ['-e', ''], opts); };
    await runAttempt({ host: 'opencode', task: '测试题目', outRoot, attempt: 1, spawn: sp });
    expect(seen!.env!.GROK_FOLDER_TRUST).toBeUndefined();
  });
});

describe('runAttempt：练习池记录', () => {
  it('配了池：attempt.json 记 {id, hash, kind}（不含目录）；没配：没有 practice 键', async () => {
    process.env.FAKE_HOST_MODE = 'ok';
    const poolDir = writePool(join(mkdtempSync(join(tmpdir(), 'rp-')), 'pool'), { id: 'pool-r' });
    const a = await runAttempt({ host: 'claude', task: '题', outRoot: mkdtempSync(join(tmpdir(), 'run-p-')), attempt: 1, spawn: fakeSpawn, practice: { dir: poolDir } });
    const withPool = JSON.parse(readFileSync(join(a.workspace, '.arena', 'attempt.json'), 'utf8'));
    expect(withPool.practice).toEqual({ id: 'pool-r', hash: expect.stringMatching(/^[0-9a-f]{64}$/), kind: 'fighter' });
    expect(JSON.stringify(withPool.practice)).not.toContain('rp-');
    expect(a.practice).toEqual(withPool.practice);
    const b = await runAttempt({ host: 'claude', task: '题', outRoot: mkdtempSync(join(tmpdir(), 'run-n-')), attempt: 1, spawn: fakeSpawn });
    expect('practice' in JSON.parse(readFileSync(join(b.workspace, '.arena', 'attempt.json'), 'utf8'))).toBe(false);
  });
});

describe('runAttempt：antigravity 手动宿主（不启动进程，等人在 Antigravity 里跑完）', () => {
  const noImage = () => {};
  const fakeSubmission = { id: 'storm-crow', hash: 'h', hashVersion: 2, at: 1, files: [], cost: null, author: { model: 'Gemini', host: 'Antigravity' } };

  it('写工作区自己的 .agents/mcp_config.json：arena 服务用 node 绝对路径、带 ARENA_RUN_ID 与容器模式；不写全局配置', async () => {
    const outRoot = mkdtempSync(join(tmpdir(), 'run-agy-cfg-'));
    let ws = '';
    const r = await runAttempt({
      host: 'antigravity', task: '测试题目', outRoot, attempt: 1, model: 'Gemini 4 Hydrogen', checkImage: noImage,
      manual: { pollMs: 5, log: () => {}, onWait: dir => { ws = dir; writeFileSync(join(dir, '.arena', 'manual-stop'), ''); } },
    });
    expect(ws).toBe(r.workspace);
    const cfg = JSON.parse(readFileSync(join(r.workspace, '.agents', 'mcp_config.json'), 'utf8'));
    const a = cfg.mcpServers.arena;
    expect(a.command).toBe(process.execPath);
    expect(a.args.join(' ')).toMatch(/tsx.*cli\.mjs .*agent-kit.*cli\.ts mcp --workspace/);
    expect(a.env).toMatchObject({ ARENA_BUILD_MODE: 'container', ARENA_SUBMIT_MODE: 'container', ARENA_BLENDER_MODE: 'container' });
    expect(a.env.ARENA_RUN_ID).toMatch(/^arena-antigravity-a1-/);
  });

  it('等到报名出现：status=submitted，manual=true，用量全空，模型取配置里的名字', async () => {
    const outRoot = mkdtempSync(join(tmpdir(), 'run-agy-ok-'));
    let polls = 0;
    const r = await runAttempt({
      host: 'antigravity', task: '测试题目', outRoot, attempt: 1, model: 'Gemini 4 Hydrogen', checkImage: noImage,
      manual: { pollMs: 5, log: () => {}, onWait: dir => {
        if (++polls === 3) {
          const p = join(dir, '.arena', 'state.json');
          const s = JSON.parse(readFileSync(p, 'utf8'));
          writeFileSync(p, JSON.stringify({ ...s, submitted: fakeSubmission }));
        }
      } },
    });
    expect(polls).toBeGreaterThanOrEqual(3);
    expect(r.status).toBe('submitted');
    expect(r.manual).toBe(true);
    expect(r.model).toBe('Gemini 4 Hydrogen');
    expect(r.usage).toEqual({ inputTokens: null, outputTokens: null, costUsd: null, model: null, turns: null });
    expect(r.nonArenaToolCalls).toEqual([]);
    expect(JSON.parse(readFileSync(join(r.workspace, '.arena', 'attempt.json'), 'utf8')).status).toBe('submitted');
  });

  it('放弃标记 .arena/manual-stop：status=not_submitted', async () => {
    const outRoot = mkdtempSync(join(tmpdir(), 'run-agy-stop-'));
    const r = await runAttempt({
      host: 'antigravity', task: '测试题目', outRoot, attempt: 1, checkImage: noImage,
      manual: { pollMs: 5, log: () => {}, onWait: dir => writeFileSync(join(dir, '.arena', 'manual-stop'), '') },
    });
    expect(r.status).toBe('not_submitted');
  });

  it('墙钟用完还没报名：status=timeout', async () => {
    const outRoot = mkdtempSync(join(tmpdir(), 'run-agy-to-'));
    const r = await runAttempt({ host: 'antigravity', task: '测试题目', outRoot, attempt: 1, checkImage: noImage, wallMs: 30, manual: { pollMs: 5, log: () => {} } });
    expect(r.status).toBe('timeout');
  });

  it('打印给人看的操作说明：工作区路径和提示词', async () => {
    const outRoot = mkdtempSync(join(tmpdir(), 'run-agy-log-'));
    const out: string[] = [];
    const r = await runAttempt({
      host: 'antigravity', task: '测试题目', outRoot, attempt: 1, checkImage: noImage,
      manual: { pollMs: 5, log: s => out.push(s), onWait: dir => writeFileSync(join(dir, '.arena', 'manual-stop'), '') },
    });
    const text = out.join('\n');
    expect(text).toContain(r.workspace);
    expect(text).toContain('按 TASK.md 完成任务');
  });
});
