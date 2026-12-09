import { isV6, RULES, type Fighter } from '@arena/sim';
import { sourceFrame } from '@arena/spec';

export type ClipLengths = Readonly<Record<string, number>>;
/** frame 从 0 开始，是相对动画组起始帧的偏移 */
export interface AnimPick { group: string; frame: number }

const clampI = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.floor(v)));

/** 根据模拟状态挑选要显示的动作与帧。只读 Fighter，不改它 */
export function pickAnim(f: Fighter, lens: ClipLengths, opts: { holdFirst?: number } = {}): AnimPick {
  const n = (name: string) => lens[name] ?? 0;
  const hold = (name: string, k: number): AnimPick | null => (n(name) ? { group: name, frame: clampI(k, 0, n(name) - 1) } : null);
  const loop = (name: string, k: number): AnimPick | null => (n(name) ? { group: name, frame: ((Math.floor(k) % n(name)) + n(name)) % n(name) } : null);
  const scaled = (name: string): AnimPick | null => hold(name, f.dur > 0 ? (f.t * n(name)) / f.dur : 0);

  let p: AnimPick | null;
  switch (f.mode) {
    case 'attack': {
      const m = f.move ? f.def.moves[f.move] : undefined;
      p = f.move ? hold(`move_${f.move}`, (m ? sourceFrame(m, f.mf) : f.mf) - 1) : null;
      break;
    }
    case 'stand': case 'landing': p = loop('idle', f.t); break;
    case 'walk_f': case 'walk_b': p = loop(f.mode, f.t); break;
    case 'crouch': p = hold('crouch', f.t); break;
    case 'prejump': p = hold('jump', f.t); break;
    case 'air': p = hold('jump', RULES.prejump + f.t); break;
    case 'dash_f': case 'dash_b': p = scaled(f.mode); break;
    case 'throw': p = hold('throw', f.mf - 1); break;
    case 'recover': p = hold('throw', RULES.throw.startup + RULES.throw.active + f.t); break;
    case 'thrown': p = hold('thrown', f.t); break;
    case 'tech': p = hold('block_stand', f.t); break;
    case 'hitstun': p = scaled('hitstun'); break;
    case 'launched': p = hold('hitstun', f.t); break;
    case 'blockstun': p = hold(f.crouching ? 'block_crouch' : 'block_stand', f.t); break;
    case 'knockdown': {
      const left = f.dur - f.t;
      const w = n('wakeup');
      // holdFirst：投摔 / 铲倒时姿态层在转，前 holdFirst 帧定格受击姿势，转完才倒下
      p = !isV6(f) && w && left <= w ? hold('wakeup', w - left) : hold('knockdown', Math.max(0, f.t - (opts.holdFirst ?? 0)));
      break;
    }
    case 'rise': p = scaled('wakeup'); break;
    case 'roll': p = n('roll') ? scaled('roll') : scaled(f.rollDir === f.facing ? 'dash_f' : 'dash_b'); break;
    case 'ko': p = hold('knockdown', f.t); break;
    case 'win': p = hold('win', f.t); break;
    default: p = null;
  }
  return p ?? { group: 'idle', frame: 0 };
}
