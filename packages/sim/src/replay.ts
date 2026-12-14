import { isStandardShape, STANDARD_BODY, type CompiledFighter } from '@arena/spec';
import { hashWorld } from './hash';
import { sanitizeInput, type FrameInput } from './input';
import { DEFAULT_RULES, rulesOf } from './rules06';
import { step } from './step';
import type { World } from './types';
import { createWorld, type WorldOptions } from './world';

export const RULES_VERSION = DEFAULT_RULES;
/** rules-0.4 起模拟逻辑不变：0.4 把公共属性改成随体型推出，0.5 改的是 AI 观测（被抓时自己看不到）。回放只记输入，所以旧回放照常重放 */
export const COMPATIBLE_RULES = ['rules-0.3', 'rules-0.4', 'rules-0.5', 'rules-0.6', 'rules-0.7', 'rules-0.8', 'rules-0.9', 'rules-0.9.1'] as const;
export const CHECKPOINT_EVERY = 60;

export interface Replay {
  version: 1;
  rules: string;
  p1: string;
  p2: string;
  startX: number;
  bestOf?: 3;
  /** 每帧一项：[P1 输入, P2 输入]，每个输入打包成 dir | buttons << 4 */
  inputs: [number, number][];
  /** 每 60 帧一个状态哈希，最后再加一个终局哈希 */
  checkpoints: string[];
}
export type InputSource = (w: World) => readonly [FrameInput, FrameInput];

export const packInput = (i: FrameInput): number => i.dir | (i.buttons << 4);
export const unpackInput = (v: number): FrameInput => ({ dir: v & 15, buttons: v >> 4 });

export function runMatch(
  p1: CompiledFighter, p2: CompiledFighter, source: InputSource, opts: WorldOptions & { maxFrames?: number } = {},
): { world: World; replay: Replay } {
  const w = createWorld(p1, p2, opts);
  const replay: Replay = { version: 1, rules: w.rules, p1: p1.id, p2: p2.id, startX: w.startX, inputs: [], checkpoints: [],
    ...(w.bestOf === 3 ? { bestOf: w.bestOf } : {}) };
  const max = opts.maxFrames ?? 25000;
  while (w.phase !== 'matchEnd' && w.frame < max) {
    const raw = source(w);
    const inp = [sanitizeInput(raw[0]), sanitizeInput(raw[1])] as const;
    replay.inputs.push([packInput(inp[0]), packInput(inp[1])]);
    step(w, inp);
    if (w.frame % CHECKPOINT_EVERY === 0) replay.checkpoints.push(hashWorld(w));
  }
  replay.checkpoints.push(hashWorld(w));
  return { world: w, replay };
}

export function playReplay(p1: CompiledFighter, p2: CompiledFighter, r: Replay): { world: World; checkpoints: string[] } {
  if (!(COMPATIBLE_RULES as readonly string[]).includes(r.rules)) throw new Error(`回放的规则版本 ${r.rules} 与当前版本 ${RULES_VERSION} 不一致（支持 ${COMPATIBLE_RULES.join('、')}）`);
  if (r.rules === 'rules-0.3' && [p1, p2].some(f => !isStandardShape(f.body ?? STANDARD_BODY))) throw new Error('rules-0.3 的回放只能配标准体型的角色（那时还没有体型）');
  if (r.p1 !== p1.id || r.p2 !== p2.id) throw new Error(`回放的角色（${r.p1} vs ${r.p2}）与传入的角色（${p1.id} vs ${p2.id}）不一致`);
  const w = createWorld(p1, p2, { startX: r.startX, rules: rulesOf(r.rules), bestOf: r.bestOf });
  const checkpoints: string[] = [];
  for (const [a, b] of r.inputs) {
    step(w, [unpackInput(a), unpackInput(b)]);
    if (w.frame % CHECKPOINT_EVERY === 0) checkpoints.push(hashWorld(w));
  }
  checkpoints.push(hashWorld(w));
  return { world: w, checkpoints };
}
