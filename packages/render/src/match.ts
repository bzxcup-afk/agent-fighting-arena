import {
  CHECKPOINT_EVERY, createWorld, hashWorld, LATEST_RULES, packInput, RULES, sanitizeInput, step,
  type FrameInput, type Replay, type RulesId, type World,
} from '@arena/sim';
import type { CompiledFighter } from '@arena/spec';
import { HudTracker } from './hud';

/**
 * 本地对局：只有这里调用 step 改写 World；同时录制输入和检查点，格式与 runMatch 相同。
 * rules 缺省为最新规则：网页上的对局一律按当前规则打，回放里记的也是这个版本。
 */
export class LocalMatch {
  w: World;
  hud = new HudTracker();
  inputs: [number, number][] = [];
  checkpoints: string[] = [];

  constructor(
    readonly p1: CompiledFighter, readonly p2: CompiledFighter,
    readonly startX: number = RULES.startX, readonly rules: RulesId = LATEST_RULES,
    readonly bestOf?: 3,
  ) {
    this.w = createWorld(p1, p2, { startX, rules, bestOf });
  }

  tick(inputs: readonly [FrameInput, FrameInput]): void {
    if (this.over) return; // 与 runMatch 一致：比赛结束后不再推进
    const inp = [sanitizeInput(inputs[0]), sanitizeInput(inputs[1])] as const;
    this.inputs.push([packInput(inp[0]), packInput(inp[1])]);
    step(this.w, inp);
    if (this.w.frame % CHECKPOINT_EVERY === 0) this.checkpoints.push(hashWorld(this.w));
    this.hud.observe(this.w);
  }

  replay(): Replay {
    return {
      version: 1, rules: this.rules, p1: this.p1.id, p2: this.p2.id, startX: this.w.startX,
      ...(this.w.bestOf === 3 ? { bestOf: this.w.bestOf } : {}),
      inputs: this.inputs.map(([a, b]) => [a, b]),
      checkpoints: [...this.checkpoints, hashWorld(this.w)],
    };
  }

  restart(): void {
    this.w = createWorld(this.p1, this.p2, { startX: this.startX, rules: this.rules, bestOf: this.bestOf });
    this.hud = new HudTracker();
    this.inputs = [];
    this.checkpoints = [];
  }

  get over(): boolean { return this.w.phase === 'matchEnd'; }
}
