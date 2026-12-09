import { describe, expect, it } from 'vitest';
import { sideBalance, type MatchRecord } from '../src/match';

const side = (balance?: string | null) => ({ id: 'x', packHash: 'h', brain: 'b', brainHash: '', strategy: {}, ...(balance !== undefined ? { balance } : {}) });
const rec = (p1?: string | null, p2?: string | null): Pick<MatchRecord, 'balance' | 'p1' | 'p2'> => ({ balance: 'bal-4', p1: side(p1), p2: side(p2) });

describe('sideBalance', () => {
  it('优先用记录里这一方的版本；null 表示来源不明', () => {
    expect(sideBalance({}, rec('bal-3', null), 0)).toBe('bal-3');
    expect(sideBalance({ job: { balance: 'bal-4' } }, rec('bal-3', null), 1)).toBeUndefined();
  });
  it('旧记录退回任务里的作品版本、任务版本、对局版本', () => {
    expect(sideBalance({ job: { balance: 'bal-3', p1: { balance: 'bal-2' } } }, rec(), 0)).toBe('bal-2');
    expect(sideBalance({ job: { balance: 'bal-3', p1: { balance: 'bal-2' } } }, rec(), 1)).toBe('bal-3');
    expect(sideBalance({}, rec(), 1)).toBe('bal-4');
  });
});
