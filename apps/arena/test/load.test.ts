import { describe, it, expect } from 'vitest';
import { fighterBase } from '../src/load';

describe('fighterBase', () => {
  it('普通角色在 /fighters/<id>/；战役作品用条目里的 base', () => {
    expect(fighterBase({ id: 'paper-crane', files: [] })).toBe('/fighters/paper-crane/');
    expect(fighterBase({ id: 'anchor-silk-fox', files: [], base: '/campaigns/p2-first/fighters/anchor-silk-fox/' })).toBe('/campaigns/p2-first/fighters/anchor-silk-fox/');
  });
});
