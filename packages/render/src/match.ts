import { createWorld, step, type FrameInput, type World } from '@arena/sim';
import type { CompiledFighter } from '@arena/spec';
import { HudTracker } from './hud';

/** 本地对局：只有这里调用 step 改写 World */
export class LocalMatch {
  w: World;
  hud = new HudTracker();

  constructor(readonly p1: CompiledFighter, readonly p2: CompiledFighter) {
    this.w = createWorld(p1, p2);
  }

  tick(inputs: readonly [FrameInput, FrameInput]): void {
    step(this.w, inputs);
    this.hud.observe(this.w);
  }

  restart(): void {
    this.w = createWorld(this.p1, this.p2);
    this.hud = new HudTracker();
  }

  get over(): boolean { return this.w.phase === 'matchEnd'; }
}
