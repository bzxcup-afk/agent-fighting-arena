import { describe, it, expect, afterEach } from 'vitest';
import { spawn, type SpawnOptions } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runAttempt } from '../src/runner';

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
