import { createHash } from 'node:crypto';
import { GENERIC_STYLES, mixSeed } from '@arena/ai-runtime';
import { readGenericBrain } from '@arena/ai-runtime/node';
import { runBrainMatch, type FighterPack, type MatchRecord } from '@arena/harness';
import { createWorld, step, unpackInput } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';

/** 进攻方：走到中距离，随机前跳，下落时出 j.H */
export const JUMPER_BRAIN = `
export function decide(o, m, s, rng) {
  if (o.self.mode === 'air') {
    if (!m.a && o.self.vy <= 0 && o.distance < 1100) { m.a = 1; return { dir: 5, buttons: ['H'] }; }
    return { dir: 5 };
  }
  m.a = 0;
  if (o.distance > 2000) return { dir: 6 };
  if (o.distance < 1600) return { dir: 4 };
  return rng.chance(0.06) ? { dir: 9 } : { dir: 5 };
}`;

/** 进攻方：停在 5H 射程外 150 u 处反复挥空 5H */
export const WHIFFER_BRAIN = `
let I; export function init(i) { I = i; }
export function decide(o, m) {
  const want = I.self.moves['5H'].reach + 150;
  if (!['stand', 'crouch', 'walk_f', 'walk_b'].includes(o.self.mode)) return { dir: 5 };
  if (o.distance > want + 100) return { dir: 6 };
  if (o.distance < want - 100) return { dir: 4 };
  m.t = (m.t || 0) + 1;
  return m.t % 2 ? { dir: 5, buttons: ['H'] } : { dir: 5 };
}`;

export interface Rate { attempts: number; success: number; rate: number }
export interface ReactionRow { delay: number; antiAir: Rate; punish: Rate; errors: number }

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
function pack(id: string, source: string, strategy: Record<string, number>, name: string): FighterPack {
  return { id, dir: '', fighter: makeTestFighter(id), manifest: null, packHash: 'test', brain: { name, source, hash: sha(source), strategy } };
}
const slotSum = (recs: MatchRecord[], side: 0 | 1, slot: string, field: 'uses' | 'hit') =>
  recs.flatMap(r => r.telemetry).reduce((a, t) => a + ((t.sides[side].slots as Record<string, { uses: number; hit: number }>)[slot]?.[field] ?? 0), 0);
/**
 * 对空统计：重放战报，按"跳跃"计数。
 * 一次跳跃 = 进攻方（P1）离地到落地；若这期间防守方（P2）的攻击命中了空中的进攻方，算一次对空成功。
 */
function airStats(r: MatchRecord, p1: FighterPack, p2: FighterPack): { jumps: number; antiAired: number } {
  if (!r.replay) return { jumps: 0, antiAired: 0 };
  const w = createWorld(p1.fighter, p2.fighter, { startX: r.replay.startX });
  let jumps = 0;
  let antiAired = 0;
  let hitThisJump = false;
  for (const [a, b] of r.replay.inputs) {
    const airBefore = w.fighters[0].y > 0;
    step(w, [unpackInput(a), unpackInput(b)]);
    const airNow = w.fighters[0].y > 0;
    if (!airBefore && airNow) { jumps++; hitThisJump = false; }
    if (airBefore && !hitThisJump && w.events.some(e => e.type === 'hit' && e.attacker === 1)) { hitThisJump = true; antiAired++; }
  }
  return { jumps, antiAired };
}
const rate = (attempts: number, success: number): Rate => ({ attempts, success, rate: attempts ? success / attempts : 0 });

export async function reactionStudy(o: { delays: number[]; matches: number; seed: number; maxFrames?: number }): Promise<ReactionRow[]> {
  const G = readGenericBrain();
  const defender = pack('defender', G, { ...GENERIC_STYLES.counter, antiAir: 1 }, 'generic:counter+aa');
  const jumper = pack('jumper', JUMPER_BRAIN, {}, 'jumper');
  const whiffer = pack('whiffer', WHIFFER_BRAIN, {}, 'whiffer');
  const rows: ReactionRow[] = [];
  for (const delay of o.delays) {
    const aa: MatchRecord[] = [];
    const pu: MatchRecord[] = [];
    let errors = 0;
    for (let k = 0; k < o.matches; k++) {
      const seed = mixSeed(o.seed, k);
      for (const [att, list] of [[jumper, aa], [whiffer, pu]] as const) {
        try {
          list.push(await runBrainMatch({ p1: { pack: att }, p2: { pack: defender }, seed, delay, startX: 1800, maxFrames: o.maxFrames }));
        } catch { errors++; }
      }
    }
    const punished = pu.flatMap(r => r.telemetry).reduce((a, t) => a + t.sides[0].punished.length, 0);
    rows.push({
      delay,
      antiAir: (() => { const t = aa.map(r => airStats(r, jumper, defender)); return rate(t.reduce((x, y) => x + y.jumps, 0), t.reduce((x, y) => x + y.antiAired, 0)); })(),
      punish: rate(slotSum(pu, 0, '5H', 'uses'), punished),
      errors: errors + [...aa, ...pu].filter(r => r.stats.some(s => s.timeouts || s.errors || s.invalid)).length,
    });
  }
  return rows;
}
