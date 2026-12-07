import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it, expect } from 'vitest';
import { loadPack } from '../src/pack';
import { runBrainMatch } from '../src/match';
import { planBatch } from '../src/batch';
import { TEST_BALANCE, writePack } from './fixtures';

const root = mkdtempSync(join(tmpdir(), 'arena-rules-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const pack = loadPack(writePack(root, 'gen'), { balance: TEST_BALANCE });

describe('规则版本贯通 harness', () => {
  it('MatchSpec.rules 决定记录和回放的版本；缺省 rules-0.5', async () => {
    const r5 = await runBrainMatch({ p1: { pack }, p2: { pack }, seed: 1, maxFrames: 300 });
    expect(r5.rules).toBe('rules-0.5');
    const r6 = await runBrainMatch({ p1: { pack }, p2: { pack }, seed: 1, maxFrames: 300, rules: 'rules-0.6' });
    expect(r6.rules).toBe('rules-0.6');
    expect(r6.replay?.rules).toBe('rules-0.6');
  });
  it('planBatch 把 rules 带进每个 job', () => {
    const e = [{ key: 'a', dir: 'A' }, { key: 'b', dir: 'B' }];
    const jobs = planBatch({ entrants: e, startXs: [1500], repeats: 1, seed: 1, rules: 'rules-0.6' });
    expect(jobs.every(j => j.rules === 'rules-0.6')).toBe(true);
  });
});
