import { describe, it, expect } from 'vitest';
import { listRoster, rosterDir, ROSTER } from '../src/roster';
import { tmpWs } from './fixtures';

describe('陪练与示例角色', () => {
  it('列出 3 个陪练 + 2 个示例，带名字、简介、是否已构建、成本', () => {
    const { fightersRoot } = tmpWs();
    const r = listRoster(fightersRoot);
    expect(r.map(x => x.id)).toEqual(ROSTER.map(x => x.id));
    expect(r.filter(x => x.role === 'sparring').map(x => x.id)).toEqual(['spar-pressure', 'spar-zoner', 'spar-counter']);
    for (const x of r) {
      expect(x.built).toBe(true);
      expect(x.cost).toEqual({ total: 300, budget: 1000 });
      expect(x.summary.length).toBeGreaterThan(0);
      expect(x.summary.length).toBeLessThanOrEqual(200);
    }
  });
  it('未知 id 抛 not_found', () => {
    const { fightersRoot } = tmpWs();
    expect(() => rosterDir(fightersRoot, 'nobody')).toThrow(/nobody/);
  });
});
