import { describe, it, expect } from 'vitest';
import { LATEST_RULES } from '@arena/sim';
import { parseRules } from '../src/rules-arg';

describe('pnpm fight 的 --rules', () => {
  it('缺省为最新规则；可以指定旧规则；未知版本报错', () => {
    expect(parseRules(undefined)).toBe(LATEST_RULES);
    expect(parseRules('rules-0.5')).toBe('rules-0.5');
    expect(() => parseRules('rules-9')).toThrow(/--rules/);
  });
});
