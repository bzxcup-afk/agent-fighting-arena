import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it, expect } from 'vitest';
import { LATEST_RULES, playReplay } from '@arena/sim';
import { loadPack, runBrainMatch, resolveBrain } from '@arena/harness';
import { readGenericBrain } from '@arena/ai-runtime/node';
import { duelUrl, duelSeedFromQuery, runDuel, type DuelSide } from '../src/duel-model';
import { PASSIVE, TEST_BALANCE, writePack } from '../../../packages/harness/test/fixtures';

const root = mkdtempSync(join(tmpdir(), 'arena-duel-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const gen = loadPack(writePack(root, 'gen'), { balance: TEST_BALANCE });
const passive = loadPack(writePack(root, 'passive', { brain: PASSIVE }), { balance: TEST_BALANCE });
const side = (p: typeof gen): DuelSide => ({ id: p.id, packHash: p.packHash, def: p.fighter, brainSource: p.brain.name === 'brain.js' ? p.brain.source : null, strategy: {} });
const generic = readGenericBrain();

describe('runDuel（网页里无界面跑完一整场）', () => {
  it('结果与 pnpm fight 的 runBrainMatch 逐帧一致：同样的种子、同样的输入、同样的检查点', async () => {
    const mine = await runDuel({ sides: [side(gen), side(passive)], brains: ['self', 'self'], seed: 11, generic });
    const theirs = await runBrainMatch({ p1: { pack: gen }, p2: { pack: passive }, seed: 11, rules: LATEST_RULES });
    expect(mine.rules).toBe(LATEST_RULES);
    expect(mine.replay!.inputs).toEqual(theirs.replay!.inputs);
    expect(mine.replay!.checkpoints).toEqual(theirs.replay!.checkpoints);
    expect(mine.result).toEqual(theirs.result);
    expect(mine.p1).toMatchObject({ id: 'gen', brain: 'generic:balanced' });
  }, 60_000);

  it('记录能被回放器复现；AI 栏可以换成通用 AI 风格', async () => {
    const r = await runDuel({ sides: [side(gen), side(passive)], brains: ['generic:pressure', 'generic:zoner'], seed: 5, generic });
    expect(r.p1.brain).toBe('generic:pressure');
    expect(r.p2.brain).toBe('generic:zoner');
    expect(playReplay(gen.fighter, passive.fighter, r.replay!).checkpoints).toEqual(r.replay!.checkpoints);
    expect(resolveBrain(gen, 'generic:pressure').hash).toBe(r.p1.brainHash);
  }, 60_000);

  it('天梯 BO3 在一场对局内最多打三个回合，平局不会追加回合，记录可回放', async () => {
    const r = await runDuel({ sides: [side(passive), side(passive)], brains: ['self', 'self'], seed: 1, generic, bestOf: 3 });
    expect(r.result).toMatchObject({ reason: 'match', winner: null, wins: [0, 0], draws: 3 });
    expect(r.replay?.bestOf).toBe(3);
    const theirs = await runBrainMatch({ p1: { pack: passive }, p2: { pack: passive }, seed: 1, rules: LATEST_RULES, bestOf: 3 });
    expect(theirs.result).toEqual(r.result);
    expect(theirs.replay).toEqual(r.replay);
    expect(playReplay(passive.fighter, passive.fighter, r.replay!).checkpoints).toEqual(r.replay!.checkpoints);
  }, 60_000);

  it('进度回调给出帧数，且中途让出事件循环（页面不卡死）', async () => {
    const frames: number[] = [];
    let yields = 0;
    const r = await runDuel({
      sides: [side(gen), side(passive)], brains: ['self', 'self'], seed: 11, generic, yieldEvery: 200,
      onProgress: f => frames.push(f), yieldFn: async () => { yields++; },
    });
    expect(frames.length).toBeGreaterThan(1);
    expect(frames.at(-1)).toBe(r.result.frames);
    expect(yields).toBeGreaterThan(0);
  }, 60_000);

  it('AI 初始化失败：抛出带角色名的错误，而不是悄悄判负', async () => {
    const bad: DuelSide = { ...side(passive), brainSource: 'export function decide( {' };
    await expect(runDuel({ sides: [side(gen), bad], brains: ['self', 'self'], seed: 1, generic })).rejects.toThrow(/P2（passive）/);
  }, 30_000);

  it('超过帧数上限时返回 frame_limit 的记录，不无限循环', async () => {
    const r = await runDuel({ sides: [side(passive), side(passive)], brains: ['self', 'self'], seed: 1, generic, maxFrames: 300 });
    expect(r.result.reason).toBe('frame_limit');
    expect(r.result.frames).toBe(300);
  }, 30_000);
});

describe('对战台网址', () => {
  it('duelSeedFromQuery：有种子就用它，没有就随机生成一个整数', () => {
    expect(duelSeedFromQuery('7')).toBe(7);
    expect(duelSeedFromQuery('')).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(duelSeedFromQuery(''))).toBe(true);
    expect(() => duelSeedFromQuery('abc')).toThrow(/种子/);
  });
});
