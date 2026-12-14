import { describe, it, expect } from 'vitest';
import { LATEST_RULES } from '@arena/sim';
import { parseRules } from '../src/rules-arg';

describe('pnpm fight 的 --rules', () => {
  it('缺省为最新规则（rules-0.9.1）；各版本都能指定；未知版本报错', () => {
    expect(parseRules(undefined)).toBe(LATEST_RULES);
    expect(parseRules(undefined)).toBe('rules-0.9.1');
    for (const r of ['rules-0.5', 'rules-0.6', 'rules-0.7', 'rules-0.8', 'rules-0.9', 'rules-0.9.1']) expect(parseRules(r)).toBe(r);
    expect(() => parseRules('rules-9')).toThrow(/--rules/);
    expect(() => parseRules('rules-0.10')).toThrow();
  });
});
