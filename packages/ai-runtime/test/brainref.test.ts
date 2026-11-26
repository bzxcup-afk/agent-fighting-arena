import { describe, it, expect } from 'vitest';
import { chooseBrain } from '../src/brainref';
import { GENERIC_STYLES } from '../src/styles';

const G = '/* generic */';
const OWN = 'export function decide(){ return { dir: 5 }; }';

describe('chooseBrain', () => {
  it('自带 AI 优先，策略取清单旋钮', () => {
    expect(chooseBrain(undefined, { source: OWN, strategy: { k: 1 } }, G)).toEqual({ name: 'brain.js', source: OWN, strategy: { k: 1 } });
    expect(chooseBrain('self', { source: OWN, strategy: {} }, G).name).toBe('brain.js');
  });
  it('没有自带 AI：通用 AI；清单有旋钮时叠加并改名', () => {
    expect(chooseBrain(undefined, { source: null, strategy: {} }, G)).toEqual({ name: 'generic:balanced', source: G, strategy: GENERIC_STYLES.balanced });
    expect(chooseBrain(undefined, { source: null, strategy: { range: 2600 } }, G)).toEqual({ name: 'generic:manifest', source: G, strategy: { ...GENERIC_STYLES.balanced, range: 2600 } });
  });
  it('指定通用风格', () => {
    expect(chooseBrain('generic:zoner', { source: OWN, strategy: {} }, G)).toEqual({ name: 'generic:zoner', source: G, strategy: GENERIC_STYLES.zoner });
    expect(chooseBrain('generic', { source: OWN, strategy: {} }, G).name).toBe('generic:balanced');
  });
  it('未知写法报错', () => {
    expect(() => chooseBrain('generic:ninja', { source: null, strategy: {} }, G)).toThrow(/ninja/);
    expect(() => chooseBrain('http://x/brain.js', { source: null, strategy: {} }, G)).toThrow(/AI/);
  });
});
