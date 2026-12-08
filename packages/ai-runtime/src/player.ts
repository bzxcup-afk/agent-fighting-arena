import { DEFAULT_RULES, relDir, type FrameInput, type InputSource, type RulesId, type Side, type World } from '@arena/sim';
import type { CompiledFighter } from '@arena/spec';
import { gameInfo } from './movelist';
import { ObsHistory } from './observe';
import { BrainSandbox, type BrainStats, type Budget } from './sandbox';
import { mixSeed } from './seed';

export class BrainPlayer {
  private constructor(readonly side: Side, private readonly sandbox: BrainSandbox) {}

  static async create(source: string, o: { side: Side; seed: number; budget?: Partial<Budget> }): Promise<BrainPlayer> {
    const sb = await BrainSandbox.create(source, { seed: mixSeed(o.seed, o.side + 1), budget: o.budget });
    return new BrainPlayer(o.side, sb);
  }

  init(self: CompiledFighter, opponent: CompiledFighter, delay: number, strategy: Record<string, number>, rules: RulesId = DEFAULT_RULES) {
    return this.sandbox.init(gameInfo(self, opponent, this.side, delay, rules), strategy);
  }

  /** AI 给出相对方向（6 = 前），按自己当前朝向换算成屏幕方向（relDir 是自反的） */
  input(w: World, hist: ObsHistory): FrameInput {
    const r = this.sandbox.decide(hist.observe(w, this.side));
    return { dir: relDir(r.out.dir, w.fighters[this.side].facing), buttons: r.out.buttons };
  }

  get stats(): BrainStats { return this.sandbox.stats; }

  dispose(): void { this.sandbox.dispose(); }
}

export function brainInputs(players: readonly [BrainPlayer, BrainPlayer], delay: number): { source: InputSource; history: ObsHistory } {
  const history = new ObsHistory(delay);
  const source: InputSource = w => {
    history.push(w);
    return [players[0].input(w, history), players[1].input(w, history)];
  };
  return { source, history };
}
