import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it, expect } from 'vitest';
import { createWorld } from '@arena/sim';
import { EXTRA_MOVES, makeTestFighter } from '@arena/spec/testing';
import { GENERIC_STYLES } from '@arena/ai-runtime';
import { loadPack, resolveBrain } from '../src/pack';
import { runBrainMatch } from '../src/match';
import { TelemetryTracker } from '../src/telemetry';
import { PASSIVE, TEST_BALANCE, writePack } from './fixtures';

const root = mkdtempSync(join(tmpdir(), 'arena-p1b-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const sum = (recs: Awaited<ReturnType<typeof runBrainMatch>>[], side: 0 | 1, slot: string) =>
  recs.flatMap(r => r.telemetry).reduce((a, t) => a + ((t.sides[side].slots as Record<string, { uses: number }>)[slot]?.uses ?? 0), 0);

describe('通用 AI 会用 P1 积木', () => {
  const tools = loadPack(writePack(root, 'tools', { moves: { '5SP': EXTRA_MOVES.buff, '6SP': EXTRA_MOVES.teleportBehind, '2SP': EXTRA_MOVES.cgrab, super: null } }), { balance: TEST_BALANCE });
  const ctr = loadPack(writePack(root, 'ctr', { moves: { '5SP': EXTRA_MOVES.counter, '6SP': null, super: null } }), { balance: TEST_BALANCE });
  const passive = loadPack(writePack(root, 'passive', { brain: PASSIVE }), { balance: TEST_BALANCE });
  const gen = loadPack(writePack(root, 'gen'), { balance: TEST_BALANCE });

  it('增益、瞬移、指令投都会用到，全程没有超时、异常、非法输出', async () => {
    const recs = [];
    for (const seed of [1, 2, 3]) recs.push(await runBrainMatch({ p1: { pack: tools, brain: resolveBrain(tools, 'generic:pressure') }, p2: { pack: passive }, seed }));
    for (const r of recs) expect(r.stats[0]).toMatchObject({ timeouts: 0, errors: 0, invalid: 0 });
    expect(sum(recs, 0, '5SP')).toBeGreaterThan(0);
    expect(sum(recs, 0, '6SP')).toBeGreaterThan(0);
    expect(sum(recs, 0, '2SP')).toBeGreaterThan(0);
  }, 120_000);

  it('面对会出招的对手，当身会用到', async () => {
    const recs = [];
    for (const seed of [1, 2, 3]) recs.push(await runBrainMatch({ p1: { pack: ctr, brain: resolveBrain(ctr, 'generic:counter') }, p2: { pack: gen, brain: resolveBrain(gen, 'generic:pressure') }, seed }));
    for (const r of recs) expect(r.stats[0]).toMatchObject({ timeouts: 0, errors: 0, invalid: 0 });
    expect(sum(recs, 0, '5SP')).toBeGreaterThan(0);
  }, 120_000);
});

describe('战报与清单', () => {
  it('瞬移、增益结束不算挥空', () => {
    const w = createWorld(makeTestFighter('a', { '6SP': EXTRA_MOVES.teleportBehind, '5SP': EXTRA_MOVES.buff }), makeTestFighter('b'));
    const t = new TelemetryTracker();
    t.observe(w);
    for (const slot of ['6SP', '5SP'] as const) {
      Object.assign(w.fighters[0], { mode: 'attack', move: slot, mf: 1, contact: false });
      t.observe(w);
      Object.assign(w.fighters[0], { mode: 'stand', move: null, mf: 0 });
      t.observe(w);
    }
    w.events = [{ type: 'round_end', winner: 0, reason: 'ko' }];
    t.observe(w);
    const s = t.rounds[0]!.sides[0].slots;
    expect(s['6SP']).toMatchObject({ uses: 1, whiff: 0 });
    expect(s['5SP']).toMatchObject({ uses: 1, whiff: 0 });
  });
  it('没有 brain.js、清单里有策略旋钮：用通用 AI + 清单旋钮', () => {
    const p = loadPack(writePack(root, 'spar', { manifest: { specVersion: '0.3', name: '陪练', strategy: { range: { value: 2600, min: 600, max: 3500, description: '理想距离' } } } }), { balance: TEST_BALANCE });
    expect(p.brain.name).toBe('generic:manifest');
    expect(p.brain.strategy).toEqual({ ...GENERIC_STYLES.balanced, range: 2600 });
  });
});
