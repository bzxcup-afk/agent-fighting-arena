import { ObsHistory, REACTION_DELAY, type BrainPlayer } from '@arena/ai-runtime';
import type { FrameInput } from '@arena/sim';
import { readInput, type KeyMap } from './keyboard';
import type { LocalMatch } from './match';

export type Controller = { kind: 'human'; keys: KeyMap } | { kind: 'brain'; player: BrainPlayer };

/** 把键盘和 AI 统一成每帧的输入源；顺序与 brainInputs 相同：先记观测快照，再取双方输入 */
export class MatchDriver {
  readonly history: ObsHistory;

  constructor(readonly match: LocalMatch, readonly ctrl: [Controller, Controller], delay: number = REACTION_DELAY) {
    this.history = new ObsHistory(delay);
  }

  step(down: ReadonlySet<string>): void {
    if (this.match.over) return;
    const w = this.match.w;
    this.history.push(w);
    const inputs = this.ctrl.map(c => (c.kind === 'human' ? readInput(down, c.keys) : c.player.input(w, this.history))) as [FrameInput, FrameInput];
    this.match.tick(inputs);
  }
}
