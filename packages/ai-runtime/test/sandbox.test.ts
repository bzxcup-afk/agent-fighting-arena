import { afterEach, describe, it, expect } from 'vitest';
import { BrainSandbox, parseOutput } from '../src/sandbox';

const live: BrainSandbox[] = [];
afterEach(() => { while (live.length) live.pop()!.dispose(); });
async function make(src: string, seed = 1, budget = {}) {
  const s = await BrainSandbox.create(src, { seed, budget });
  live.push(s);
  return s;
}
async function ready(src: string, seed = 1, strategy: Record<string, number> = {}, budget = {}) {
  const s = await make(src, seed, budget);
  expect(s.init({ side: 0 }, strategy)).toEqual({ ok: true });
  return s;
}

describe('parseOutput', () => {
  it('合法输出转成位掩码', () => {
    expect(parseOutput('{"dir":6,"buttons":["L","SP"]}')).toEqual({ dir: 6, buttons: 1 | 4 });
    expect(parseOutput('{"dir":2}')).toEqual({ dir: 2, buttons: 0 });
  });
  it('非法输出返回 null', () => {
    for (const s of ['null', '"hi"', '{}', '{"dir":0}', '{"dir":10}', '{"dir":5.5}', '{"dir":"5"}',
      '{"dir":5,"buttons":["X"]}', '{"dir":5,"buttons":["toString"]}', '{"dir":5,"buttons":"L"}', 'not json']) {
      expect(parseOutput(s), s).toBeNull();
    }
  });
});

describe('BrainSandbox：正常路径', () => {
  it('调用 decide 并返回相对方向与按键', async () => {
    const s = await ready(`export function decide(obs){ return { dir: obs.want, buttons: ['H'] }; }`);
    expect(s.decide({ want: 6 })).toEqual({ out: { dir: 6, buttons: 2 }, status: 'ok' });
  });
  it('init 收到 info；memory 跨帧保留；strategy 可读', async () => {
    const s = await ready(`let side; export function init(i){ side = i.side; }
      export function decide(o, mem, st){ mem.n = (mem.n || 0) + 1; return { dir: mem.n === 2 ? st.d : 5 + side }; }`, 1, { d: 3 });
    expect(s.decide({}).out.dir).toBe(5);
    expect(s.decide({}).out.dir).toBe(3);
  });
  it('init 可以不导出', async () => {
    await ready(`export function decide(){ return { dir: 5 }; }`);
  });
  it('同一种子的随机序列相同，不同种子不同；Math.random 走同一条序列', async () => {
    const src = `export function decide(o, m, s, rng){ return { dir: 1 + (o.k % 2 ? rng.int(9) : Math.floor(Math.random() * 9)) }; }`;
    const seq = async (seed: number) => { const s = await ready(src, seed); return Array.from({ length: 50 }, (_, k) => s.decide({ k }).out.dir); };
    const a = await seq(7);
    expect(await seq(7)).toEqual(a);
    expect(await seq(8)).not.toEqual(a);
  });
  it('沙箱里没有时钟、网络、文件、宿主对象', async () => {
    const s = await ready(`export function decide(){
      const names = ['Date', 'performance', 'require', 'process', 'fetch', 'WebAssembly', 'setTimeout'];
      return { dir: names.every(n => typeof globalThis[n] === 'undefined') ? 6 : 4 }; }`);
    expect(s.decide({}).out.dir).toBe(6);
  });
});

describe('BrainSandbox：预算与异常', () => {
  it('死循环被中断：这一帧中立并记一次超时，下一帧照常', async () => {
    const s = await ready(`export function decide(o, mem){ if (!mem.done) { mem.done = true; for(;;){} } return { dir: 6 }; }`);
    const r = s.decide({});
    expect(r.status).toBe('timeout');
    expect(r.out).toEqual({ dir: 5, buttons: 0 });
    expect(s.decide({}).out.dir).toBe(6);
    expect(s.stats).toMatchObject({ frames: 2, timeouts: 1, errors: 0 });
    expect(s.stats.firstProblem).toMatch(/第 1 帧 timeout/);
  });
  it('抛出异常：中立并记错误', async () => {
    const s = await ready(`export function decide(){ throw new Error('坏了'); }`);
    const r = s.decide({});
    expect(r.status).toBe('error');
    expect(r.message).toContain('坏了');
    expect(s.stats.errors).toBe(1);
  });
  it('内存超限：中立并记错误，之后沙箱仍可用', async () => {
    const s = await ready(`export function decide(o, mem){ if (!mem.hog) { mem.hog = true; const a = []; for(;;) a.push(new Array(1e5).fill(1)); } return { dir: 6 }; }`, 1, {}, { decideTicks: 1e9 });
    expect(s.decide({}).status).toBe('error');
    expect(s.decide({}).out.dir).toBe(6);
  });
  it('无限递归：报错而不是让宿主崩溃', async () => {
    const s = await ready(`function f(){ return f() + 1; } export function decide(){ return { dir: f() }; }`);
    expect(s.decide({}).status).toBe('error');
  });
  it('返回 Promise、undefined 或非法值：记为 invalid', async () => {
    const s = await ready(`export function decide(o){ return [Promise.resolve({dir:6}), undefined, 'x', { dir: 5, buttons: ['toString'] }][o.k]; }`);
    for (let k = 0; k < 4; k++) expect(s.decide({ k }).status).toBe('invalid');
    expect(s.stats.invalid).toBe(4);
  });
  it('超时计数是确定的：同样的源码和调用序列，状态序列完全相同', async () => {
    const src = `export function decide(o){ let s = 0; for (let i = 0; i < (o.k % 5) * 4000; i++) s += i; return { dir: 5 + (s % 2) }; }`;
    const run = async () => { const s = await ready(src, 1, {}, { decideTicks: 1 }); return Array.from({ length: 200 }, (_, k) => s.decide({ k }).status).join(','); };
    const a = await run();
    expect(a).toContain('timeout');
    expect(a).toContain('ok');
    expect(await run()).toBe(a);
  });
  it('连续 2000 次调用后释放不抛异常（宿主句柄没有泄漏）', async () => {
    const s = await make(`export function decide(o, m){ m.x = [o.k, { a: o }]; return { dir: 5, buttons: ['L'] }; }`);
    s.init({}, {});
    for (let k = 0; k < 2000; k++) s.decide({ k, pad: 'x'.repeat(200) });
    live.pop();
    expect(() => s.dispose()).not.toThrow();
    expect(() => s.dispose()).not.toThrow();
  });
});

describe('BrainSandbox：加载与 init 失败', () => {
  const cases: [string, string, RegExp][] = [
    ['语法错误', 'export function decide( {', /SyntaxError/],
    ['没有导出 decide', 'export function init(){}', /decide/],
    ['import 外部模块', `import fs from 'fs'; export function decide(){ return { dir: 5 }; }`, /fs/],
    ['顶层死循环', 'for(;;){} export function decide(){}', /interrupted|超时/],
    ['init 抛异常', `export function init(){ throw new Error('初始化失败'); } export function decide(){}`, /初始化失败/],
  ];
  for (const [name, src, msg] of cases) {
    it(name, async () => {
      const s = await make(src);
      const r = s.init({}, {});
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(msg);
      expect(s.decide({}).status).toBe('error');
    });
  }
  it('一个沙箱坏掉不影响新建的沙箱', async () => {
    await make('for(;;){} export function decide(){}');
    await ready(`export function decide(){ return { dir: 6 }; }`);
  });
});
