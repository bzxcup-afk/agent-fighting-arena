import { describe, it, expect } from 'vitest';
import { pickOption } from '../src/options';

describe('pickOption', () => {
  it('未给出时用缺省值', () => {
    expect(pickOption(undefined, ['single', 'per-pair'] as const, 'single', 'mode')).toBe('single');
  });
  it('给出合法值时原样返回', () => {
    expect(pickOption('per-pair', ['single', 'per-pair'] as const, 'single', 'mode')).toBe('per-pair');
  });
  it('拼错的值直接报错，不会悄悄换成别的口径', () => {
    expect(() => pickOption('perpair', ['single', 'per-pair'] as const, 'single', 'mode')).toThrow(/--mode.*perpair.*single.*per-pair/);
    expect(() => pickOption('outliers', ['outlier', 'dominant'] as const, 'outlier', 'criterion')).toThrow(/--criterion/);
  });
});
