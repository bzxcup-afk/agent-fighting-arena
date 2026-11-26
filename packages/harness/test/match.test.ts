import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it, expect } from 'vitest';
import { REACTION_DELAY } from '@arena/ai-runtime';
import { playReplay } from '@arena/sim';
import { loadPack, resolveBrain } from '../src/pack';
import { runBrainMatch, type MatchSpec } from '../src/match';
import { PASSIVE, TEST_BALANCE, writePack } from './fixtures';

const root = mkdtempSync(join(tmpdir(), 'arena-match-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const gen = loadPack(writePack(root, 'gen'), { balance: TEST_BALANCE });
const passive = loadPack(writePack(root, 'passive', { brain: PASSIVE }), { balance: TEST_BALANCE });
const spec = (o: Partial<MatchSpec> = {}): MatchSpec => ({ p1: { pack: gen }, p2: { pack: passive }, seed: 11, ...o });

describe('runBrainMatch', () => {
  it('打完一整场，记录元数据，回放可复现', async () => {
    const r = await runBrainMatch(spec());
    expect(r.result).toMatchObject({ winner: 0, reason: 'match', initErrors: [null, null] });
    expect(r.p1).toMatchObject({ id: 'gen', brain: 'generic:balanced', packHash: gen.packHash });
    expect(r.p2.brain).toBe('brain.js');
    expect(r.delay).toBe(REACTION_DELAY);
    expect(r.stats[0]).toMatchObject({ timeouts: 0, errors: 0, invalid: 0 });
    const re = playReplay(gen.fighter, passive.fighter, r.replay!);
    expect(re.checkpoints).toEqual(r.replay!.checkpoints);
  }, 30_000);

  it('同一个 MatchSpec 跑两遍完全一致；换种子输入不同', async () => {
    const a = await runBrainMatch(spec());
    const b = await runBrainMatch(spec());
    expect(b.replay!.checkpoints).toEqual(a.replay!.checkpoints);
    expect(b.stats).toEqual(a.stats);
    const c = await runBrainMatch(spec({ seed: 12 }));
    expect(c.replay!.inputs).not.toEqual(a.replay!.inputs);
  }, 60_000);

  it('init 失败判负；双方都失败判平', async () => {
    const bad = { pack: passive, brain: { ...resolveBrain(passive), source: 'export function decide( {', name: 'bad' } };
    const r = await runBrainMatch(spec({ p1: bad }));
    expect(r.result).toMatchObject({ winner: 1, reason: 'forfeit' });
    expect(r.result.initErrors[0]).toMatch(/SyntaxError/);
    expect(r.replay).toBeNull();
    const both = await runBrainMatch(spec({ p1: bad, p2: bad }));
    expect(both.result).toMatchObject({ winner: null, reason: 'forfeit' });
  });

  it('每帧都死循环的 AI：比赛照常打完，每帧记为超时，对手获胜', async () => {
    const loop = { pack: passive, brain: { ...resolveBrain(passive), source: 'export function decide(){ for(;;){} }', name: 'loop' } };
    const r = await runBrainMatch(spec({ p2: loop, budget: { decideTicks: 2 } }));
    expect(r.result.winner).toBe(0);
    expect(r.stats[1].timeouts).toBe(r.stats[1].frames);
    expect(r.stats[1].frames).toBeGreaterThan(100);
  }, 60_000);

  it('起始距离和延迟可以指定', async () => {
    const r = await runBrainMatch(spec({ startX: 2500, delay: 8, maxFrames: 300 }));
    expect(r.startX).toBe(2500);
    expect(r.delay).toBe(8);
    expect(r.result.reason).toBe('frame_limit');
  });

  it('每一局都有战报，回合数与比分一致', async () => {
    const r = await runBrainMatch(spec());
    expect(r.telemetry).toHaveLength(r.result.wins[0] + r.result.wins[1] + r.result.draws);
    expect(r.telemetry[0]!.sides[0].damageDealt).toBeGreaterThan(0);
    expect(r.telemetry[0]!.facts.length).toBeGreaterThan(0);
  }, 30_000);
});
