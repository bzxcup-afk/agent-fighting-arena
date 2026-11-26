import { RULES, type SimEvent, type World } from '@arena/sim';

export interface HudModel {
  names: [string, string];
  hp: [number, number];
  meter: [number, number];
  timer: number;
  round: number;
  wins: [number, number];
  combo: [number, number];
  banner: string | null;
}

const COMBO_SHOW = 60;
const ROUND_BANNER = 60;
type RoundEnd = Extract<SimEvent, { type: 'round_end' }>;

/** 从每帧的事件里记下 HUD 需要的短期状态（连段数、本局结束原因） */
export class HudTracker {
  private lastEnd: RoundEnd | null = null;
  private readonly combo: [{ n: number; until: number }, { n: number; until: number }] = [{ n: 0, until: 0 }, { n: 0, until: 0 }];

  observe(w: World): void {
    if (w.phase === 'fight') this.lastEnd = null;
    for (const e of w.events) {
      if (e.type === 'round_end') this.lastEnd = e;
      if (e.type === 'hit' && e.combo >= 2) this.combo[e.attacker] = { n: e.combo, until: w.frame + COMBO_SHOW };
    }
  }

  clone(): HudTracker {
    const c = new HudTracker();
    c.lastEnd = this.lastEnd;
    c.combo[0] = { ...this.combo[0] };
    c.combo[1] = { ...this.combo[1] };
    return c;
  }

  model(w: World, names: [string, string]): HudModel {
    const [a, b] = w.fighters;
    const ratio = (v: number, max: number) => Math.max(0, Math.min(1, v / max));
    return {
      names,
      hp: [ratio(a.hp, RULES.hp), ratio(b.hp, RULES.hp)],
      meter: [ratio(a.meter, RULES.meter.max), ratio(b.meter, RULES.meter.max)],
      timer: Math.max(0, Math.ceil(w.timer / 60)),
      round: w.round,
      wins: [w.wins[0], w.wins[1]],
      combo: [0, 1].map(i => (w.frame < this.combo[i as 0 | 1].until ? this.combo[i as 0 | 1].n : 0)) as [number, number],
      banner: this.banner(w, names),
    };
  }

  private banner(w: World, names: [string, string]): string | null {
    if (w.phase === 'matchEnd') {
      const win = w.result?.winner ?? null;
      return `${win === null ? '平局' : `${names[win]} 获胜`} — 按 Enter 再来一局`;
    }
    if (w.phase === 'roundEnd') return this.lastEnd?.reason === 'time' ? '时间到' : 'K.O.';
    if (w.timer > RULES.roundFrames - ROUND_BANNER) return `第 ${w.round} 局`;
    return null;
  }
}
