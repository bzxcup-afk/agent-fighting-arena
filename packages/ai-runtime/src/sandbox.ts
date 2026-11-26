import { newQuickJSWASMModule, type QuickJSContext, type QuickJSHandle, type QuickJSRuntime } from 'quickjs-emscripten';

export interface Budget { initTicks: number; decideTicks: number; memoryBytes: number; stackBytes: number }
/** 预算按 QuickJS 中断回调的次数计（约每几千个操作一次），计数是确定的 */
export const BUDGET: Budget = { initTicks: 2000, decideTicks: 20, memoryBytes: 16 * 1024 * 1024, stackBytes: 128 * 1024 };

export type DecideStatus = 'ok' | 'timeout' | 'error' | 'invalid';
export interface BrainOutput { dir: number; buttons: number }
export interface DecideResult { out: BrainOutput; status: DecideStatus; message?: string }
export interface BrainStats { frames: number; timeouts: number; errors: number; invalid: number; firstProblem: string | null }

const NEUTRAL_OUT: BrainOutput = { dir: 5, buttons: 0 };
const BTN_BITS: Record<string, number> = { L: 1, H: 2, SP: 4, G: 8 };

export function parseOutput(json: string): BrainOutput | null {
  let v: unknown;
  try { v = JSON.parse(json); } catch { return null; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const { dir, buttons } = v as { dir?: unknown; buttons?: unknown };
  if (typeof dir !== 'number' || !Number.isInteger(dir) || dir < 1 || dir > 9) return null;
  if (buttons !== undefined && !Array.isArray(buttons)) return null;
  let bits = 0;
  for (const b of (buttons ?? []) as unknown[]) {
    if (typeof b !== 'string' || !Object.hasOwn(BTN_BITS, b)) return null;
    bits |= BTN_BITS[b]!;
  }
  return { dir, buttons: bits };
}

/** 沙箱前置脚本：带种子的随机数（mulberry32），替换 Math.random，删除 Date */
const prelude = (seed: number) => `(() => {
  let s = ${seed >>> 0};
  const next = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng = Object.freeze({ next, int: n => Math.floor(next() * n), chance: p => next() < p });
  Object.defineProperty(globalThis, '__rng', { value: rng });
  Math.random = next;
  delete globalThis.Date;
})();`;

/** 宿主与 AI 之间的胶水：参数和返回值都走 JSON 字符串 */
const GLUE = `
globalThis.__mem = {};
globalThis.__strategy = Object.freeze({});
globalThis.__setStrategy = j => { globalThis.__strategy = Object.freeze(JSON.parse(j)); };
globalThis.__init = j => {
  if (typeof __brain.decide !== 'function') throw new Error('brain.js 必须导出 decide 函数');
  if (typeof __brain.init === 'function') __brain.init(JSON.parse(j));
};
globalThis.__decide = j => {
  const r = __brain.decide(JSON.parse(j), __mem, __strategy, __rng);
  return JSON.stringify(r === undefined ? null : r);
};`;

const clip = (s: string, n = 300) => (s.length > n ? s.slice(0, n) + '…' : s);

function errText(vm: QuickJSContext, h: QuickJSHandle): string {
  const d = vm.dump(h) as unknown;
  if (d && typeof d === 'object') {
    const e = d as { name?: string; message?: string };
    return clip(`${e.name ?? 'Error'}: ${e.message ?? ''}`);
  }
  return clip(String(d));
}

type CallResult = { ok: true; value: string } | { ok: false; timeout: boolean; message: string };

export class BrainSandbox {
  readonly stats: BrainStats = { frames: 0, timeouts: 0, errors: 0, invalid: 0, firstProblem: null };
  loadError: string | null = null;
  private ticks = 0;
  private limit = Infinity;
  private fns: { init: QuickJSHandle; decide: QuickJSHandle; strategy: QuickJSHandle } | null = null;
  private initialized = false;
  private disposed = false;

  private constructor(private readonly rt: QuickJSRuntime, private readonly vm: QuickJSContext, private readonly budget: Budget) {}

  static async create(source: string, o: { seed: number; budget?: Partial<Budget> }): Promise<BrainSandbox> {
    const budget = { ...BUDGET, ...o.budget };
    // 每个 AI 独占一个 WASM 实例：一个沙箱被弄坏，不会波及对手或下一场
    const Q = await newQuickJSWASMModule();
    const rt = Q.newRuntime();
    rt.setMemoryLimit(budget.memoryBytes);
    rt.setMaxStackSize(budget.stackBytes);
    const sb = new BrainSandbox(rt, rt.newContext(), budget);
    rt.setInterruptHandler(() => ++sb.ticks > sb.limit);
    sb.load(source, o.seed);
    return sb;
  }

  private load(source: string, seed: number): void {
    this.ticks = 0;
    this.limit = this.budget.initTicks;
    const run = (code: string, name: string, module: boolean): QuickJSHandle => {
      const r = this.vm.evalCode(code, name, module ? { type: 'module' } : undefined);
      if (r.error) {
        const m = errText(this.vm, r.error);
        r.error.dispose();
        throw new Error(this.ticks > this.limit ? `加载超时（${m}）` : m);
      }
      return r.value;
    };
    try {
      run(prelude(seed), 'prelude.js', false).dispose();
      const ns = run(source, 'brain.js', true);
      this.vm.setProp(this.vm.global, '__brain', ns);
      ns.dispose();
      run(GLUE, 'glue.js', false).dispose();
      this.fns = {
        init: this.vm.getProp(this.vm.global, '__init'),
        decide: this.vm.getProp(this.vm.global, '__decide'),
        strategy: this.vm.getProp(this.vm.global, '__setStrategy'),
      };
    } catch (e) {
      this.loadError = (e as Error).message;
    } finally {
      this.limit = Infinity;
    }
  }

  private call(fn: QuickJSHandle, arg: string, limit: number): CallResult {
    this.ticks = 0;
    this.limit = limit;
    const a = this.vm.newString(arg);
    const r = this.vm.callFunction(fn, this.vm.undefined, a);
    a.dispose();
    const timeout = this.ticks > limit;
    this.limit = Infinity;
    if (r.error) {
      const message = errText(this.vm, r.error);
      r.error.dispose();
      return { ok: false, timeout, message };
    }
    const value = this.vm.typeof(r.value) === 'string' ? this.vm.getString(r.value) : '';
    r.value.dispose();
    return { ok: true, value };
  }

  init(info: unknown, strategy: Record<string, number>): { ok: true } | { ok: false; error: string } {
    if (!this.fns) return { ok: false, error: this.loadError ?? '沙箱未加载' };
    const s = this.call(this.fns.strategy, JSON.stringify(strategy), this.budget.initTicks);
    if (!s.ok) return { ok: false, error: s.message };
    const r = this.call(this.fns.init, JSON.stringify(info), this.budget.initTicks);
    if (!r.ok) return { ok: false, error: r.timeout ? `init 超时（${r.message}）` : r.message };
    this.initialized = true;
    return { ok: true };
  }

  setStrategy(strategy: Record<string, number>): void {
    if (this.fns) this.call(this.fns.strategy, JSON.stringify(strategy), this.budget.initTicks);
  }

  decide(obs: unknown): DecideResult {
    this.stats.frames++;
    if (!this.fns || !this.initialized) return this.fail('error', this.loadError ?? 'init 没有成功');
    const r = this.call(this.fns.decide, JSON.stringify(obs), this.budget.decideTicks);
    if (!r.ok) return this.fail(r.timeout ? 'timeout' : 'error', r.message);
    const out = parseOutput(r.value);
    return out ? { out, status: 'ok' } : this.fail('invalid', `非法输出：${clip(r.value, 120)}`);
  }

  private fail(status: Exclude<DecideStatus, 'ok'>, message: string): DecideResult {
    if (status === 'timeout') this.stats.timeouts++;
    else if (status === 'error') this.stats.errors++;
    else this.stats.invalid++;
    this.stats.firstProblem ??= `第 ${this.stats.frames} 帧 ${status}：${message}`;
    return { out: NEUTRAL_OUT, status, message };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    try {
      if (this.fns) { this.fns.init.dispose(); this.fns.decide.dispose(); this.fns.strategy.dispose(); }
      this.vm.dispose();
      this.rt.dispose();
    } catch {
      // 实例已损坏：它是独占的，直接丢弃即可
    }
  }
}
