import { afterEach, describe, it, expect } from 'vitest';
import { BrainPlayer, GENERIC_STYLES, REACTION_DELAY } from '@arena/ai-runtime';
import { readGenericBrain } from '@arena/ai-runtime/node';
import { LATEST_RULES, playReplay, RULES } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { runBrainMatch, type FighterPack } from '@arena/harness';
import { LocalMatch } from '../src/match';
import { MatchDriver } from '../src/driver';
import { buildRecord, sha256Hex } from '../src/record';
import { P1_KEYS } from '../src/keyboard';

const A = makeTestFighter('a');
const B = makeTestFighter('b');
const G = readGenericBrain();
const live: BrainPlayer[] = [];
afterEach(() => { while (live.length) live.pop()!.dispose(); });
async function brain(side: 0 | 1, seed: number, style: keyof typeof GENERIC_STYLES) {
  const p = await BrainPlayer.create(G, { side, seed });
  live.push(p);
  expect(p.init(side === 0 ? A : B, side === 0 ? B : A, REACTION_DELAY, GENERIC_STYLES[style], LATEST_RULES)).toEqual({ ok: true });
  return p;
}
const side = (id: string, brainName: string) => ({ id, packHash: 'x', brain: brainName, brainHash: 'y', strategy: {} });

describe('LocalMatch 录制', () => {
  it('回放能被 playReplay 复现，检查点一致', () => {
    const m = new LocalMatch(A, B);
    for (let k = 0; k < 700; k++) m.tick([{ dir: 1 + (k % 9), buttons: k % 17 === 0 ? 1 : 0 }, { dir: 5, buttons: 0 }]);
    const r = m.replay();
    expect(r.inputs).toHaveLength(700);
    expect(playReplay(A, B, r).checkpoints).toEqual(r.checkpoints);
  });
  it('比赛结束后不再推进，也不再记录', () => {
    const m = new LocalMatch(A, B);
    let guard = 0;
    while (!m.over && guard++ < 30000) m.tick([{ dir: 5, buttons: 0 }, { dir: 5, buttons: 0 }]);
    const n = m.inputs.length;
    const f = m.w.frame;
    m.tick([{ dir: 6, buttons: 1 }, { dir: 5, buttons: 0 }]);
    expect(m.inputs).toHaveLength(n);
    expect(m.w.frame).toBe(f);
    expect(playReplay(A, B, m.replay()).checkpoints).toEqual(m.replay().checkpoints);
  });
  it('缺省按最新规则打，回放记录实际规则；也可以指定旧规则', () => {
    const m = new LocalMatch(A, B);
    expect(m.w.rules).toBe(LATEST_RULES);
    expect(m.w.fighters.map(f => f.rules)).toEqual([LATEST_RULES, LATEST_RULES]);
    expect(m.replay().rules).toBe(LATEST_RULES);
    m.restart();
    expect(m.w.rules).toBe(LATEST_RULES);
    const old = new LocalMatch(A, B, RULES.startX, 'rules-0.5');
    expect(old.w.rules).toBe('rules-0.5');
    expect(old.replay().rules).toBe('rules-0.5');
  });
  it('起始距离可以指定', () => {
    expect(new LocalMatch(A, B, 2500).replay().startX).toBe(2500);
    expect(new LocalMatch(A, B).replay().startX).toBe(RULES.startX);
  });
});

describe('MatchDriver', () => {
  it('人机：键盘一方按键生效，AI 一方自己行动', async () => {
    const m = new LocalMatch(A, B);
    const d = new MatchDriver(m, [{ kind: 'human', keys: P1_KEYS }, { kind: 'brain', player: await brain(1, 3, 'pressure') }]);
    for (let k = 0; k < 120; k++) d.step(new Set(['KeyD']));
    expect(m.w.fighters[0].x).toBeGreaterThan(-1500);
    expect(m.w.fighters[1].x).not.toBe(1500);
  });
  it('与 harness 的 runBrainMatch 同种子时，检查点逐个相同（两条代码路径一致）', async () => {
    const seed = 21;
    const m = new LocalMatch(A, B);
    const d = new MatchDriver(m, [{ kind: 'brain', player: await brain(0, seed, 'pressure') }, { kind: 'brain', player: await brain(1, seed, 'zoner') }]);
    for (let k = 0; k < 600; k++) d.step(new Set());
    const pack = (f: typeof A, style: keyof typeof GENERIC_STYLES): FighterPack => ({
      id: f.id, dir: '', fighter: f, manifest: null, packHash: 'x',
      brain: { name: `generic:${style}`, source: G, hash: 'h', strategy: GENERIC_STYLES[style] },
    });
    const rec = await runBrainMatch({ p1: { pack: pack(A, 'pressure') }, p2: { pack: pack(B, 'zoner') }, seed, maxFrames: 600, rules: LATEST_RULES });
    expect(m.replay().checkpoints.slice(0, 10)).toEqual(rec.replay!.checkpoints.slice(0, 10));
  }, 60_000);
});

describe('buildRecord', () => {
  it('生成与 harness 相同格式的记录；键盘一方统计全 0', async () => {
    const m = new LocalMatch(A, B);
    const d = new MatchDriver(m, [{ kind: 'human', keys: P1_KEYS }, { kind: 'brain', player: await brain(1, 5, 'counter') }]);
    for (let k = 0; k < 300; k++) d.step(new Set());
    const r = buildRecord(m, { seed: 5, delay: REACTION_DELAY, sides: [side('a', 'keyboard'), side('b', 'generic:counter')], stats: [null, live[0]!.stats] });
    expect(r).toMatchObject({ version: 1, rules: LATEST_RULES, seed: 5, delay: REACTION_DELAY, startX: RULES.startX, telemetry: [] });
    expect(r.result.reason).toBe('frame_limit');
    expect(r.stats[0]).toEqual({ frames: 300, timeouts: 0, errors: 0, invalid: 0, firstProblem: null });
    expect(r.stats[1].frames).toBe(300);
    expect(playReplay(A, B, r.replay!).checkpoints).toEqual(r.replay!.checkpoints);
  });
  it('sha256Hex 与 Node crypto 一致', async () => {
    const { createHash } = await import('node:crypto');
    expect(await sha256Hex('角色\n{}')).toBe(createHash('sha256').update('角色\n{}').digest('hex'));
  });
});
