import { describe, it, expect } from 'vitest';
import { reactionStudy } from '../src/reaction';

describe('反应延迟研究（小样本）', () => {
  it('两个场景都有出招和统计；对空成功率不随延迟变大而升高', async () => {
    const rows = await reactionStudy({ delays: [4, 20], matches: 4, seed: 1, maxFrames: 3600 });
    expect(rows.map(r => r.delay)).toEqual([4, 20]);
    for (const r of rows) {
      expect(r.errors).toBe(0);
      expect(r.antiAir.attempts).toBeGreaterThan(0);
      expect(r.punish.attempts).toBeGreaterThan(0);
      expect(r.antiAir.rate).toBe(r.antiAir.success / r.antiAir.attempts);
    }
    expect(rows[1]!.antiAir.rate).toBeLessThanOrEqual(rows[0]!.antiAir.rate);
  }, 300_000);
});
