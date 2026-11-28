import { describe, it, expect, afterEach } from 'vitest';
import { resolve } from 'node:path';
import { BlenderSession } from '../src/blender-session';

const FAKE = { command: process.execPath, args: [resolve(import.meta.dirname, 'fake-blender.mjs')] };
let s: BlenderSession | null = null;
afterEach(() => { s?.close(); s = null; });

describe('BlenderSession（假服务器）', () => {
  it('忽略启动杂项输出，按 id 配对响应，返回用户输出', async () => {
    s = new BlenderSession(FAKE);
    expect(await s.request('exec', { code: 'print:hello' })).toMatchObject({ ok: true, stdout: 'hello', error: null, restarted: false });
  });
  it('无前缀的杂项行不破坏协议', async () => {
    s = new BlenderSession(FAKE);
    expect(await s.request('exec', { code: 'noise' })).toMatchObject({ ok: true });
  });
  it('状态在调用之间保留；reset 清空', async () => {
    s = new BlenderSession(FAKE);
    await s.request('exec', { code: 'inc' });
    expect((await s.request('exec', { code: 'inc' })).stdout).toBe('2');
    await s.request('reset', {});
    expect((await s.request('exec', { code: 'inc' })).stdout).toBe('1');
  });
  it('用户代码报错：ok=false 带错误信息，会话仍可用', async () => {
    s = new BlenderSession(FAKE);
    expect(await s.request('exec', { code: 'throw:NameError: x' })).toMatchObject({ ok: false, error: 'NameError: x' });
    expect((await s.request('exec', { code: 'print:ok' })).ok).toBe(true);
  });
  it('超时：结束进程并报错；下一次调用自动重启，标明 restarted', async () => {
    s = new BlenderSession(FAKE, { timeoutMs: 300 });
    await s.request('exec', { code: 'inc' });
    const r = await s.request('exec', { code: 'hang' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/超时/);
    expect(s.alive).toBe(false);
    const n = await s.request('exec', { code: 'inc' });
    expect(n).toMatchObject({ ok: true, stdout: '1', restarted: true });
  });
  it('进程崩溃：当前请求报错；下一次调用自动重启', async () => {
    s = new BlenderSession(FAKE);
    const r = await s.request('exec', { code: 'crash' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/退出|崩溃/);
    expect((await s.request('exec', { code: 'print:back' }))).toMatchObject({ ok: true, stdout: 'back', restarted: true });
  });
  it('并发请求按顺序执行（Blender 单线程）', async () => {
    s = new BlenderSession(FAKE);
    const rs = await Promise.all([1, 2, 3].map(() => s!.request('exec', { code: 'inc' })));
    expect(rs.map(r => r.stdout)).toEqual(['1', '2', '3']);
  });
  it('终审 I1：可执行文件启动不了（error 事件）时请求报错、不崩溃', async () => {
    s = new BlenderSession({ command: 'Z:/definitely/not/blender.exe', args: [] });
    const r = await s.request('exec', { code: 'print:x' });
    expect(r.ok).toBe(false);
    expect(r.error).toBeTruthy();
  });
  it('终审 I2：带前缀但不是 JSON 的行被忽略，不崩溃', async () => {
    s = new BlenderSession(FAKE);
    expect(await s.request('exec', { code: 'badrpc' })).toMatchObject({ ok: true });
    expect((await s.request('exec', { code: 'print:still' })).stdout).toBe('still');
  });
  it('终审 I2：协议行前面粘着没换行的杂项输出也能识别', async () => {
    s = new BlenderSession(FAKE, { timeoutMs: 2000 });
    expect(await s.request('exec', { code: 'glued' })).toMatchObject({ ok: true });
  });
});
