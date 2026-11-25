import { describe, it, expect } from 'vitest';
import { SPEC_VERSION } from '../src/index';

describe('spec 版本', () => {
  it('固定为 0.3', () => {
    expect(SPEC_VERSION).toBe('0.3');
  });
});
