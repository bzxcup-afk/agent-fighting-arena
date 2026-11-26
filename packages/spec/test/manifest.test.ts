import { describe, it, expect } from 'vitest';
import { strategyDefaults, validateManifest } from '../src/manifest';

const base = { specVersion: '0.3', name: '纸鹤' };

describe('validateManifest', () => {
  it('接受最小清单', () => {
    expect(validateManifest(base).ok).toBe(true);
  });
  it('接受作者、主题色和策略旋钮', () => {
    const r = validateManifest({
      ...base, author: { model: 'm', host: 'h' }, color: '#aa3300',
      strategy: { aggression: { value: 0.5, min: 0, max: 1, description: '进攻欲望' } },
    });
    expect(r.ok).toBe(true);
    expect(strategyDefaults(r.manifest)).toEqual({ aggression: 0.5 });
  });
  it('旋钮默认值超出范围时报错，并指出路径', () => {
    const r = validateManifest({ ...base, strategy: { a: { value: 2, min: 0, max: 1, description: '' } } });
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.path).toBe('manifest.json#strategy.a');
  });
  it('旋钮名必须是标识符', () => {
    const r = validateManifest({ ...base, strategy: { 'bad name': { value: 0, min: 0, max: 1, description: '' } } });
    expect(r.ok).toBe(false);
  });
  it('旋钮最多 16 个', () => {
    const strategy = Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`k${i}`, { value: 0, min: 0, max: 1, description: '' }]));
    expect(validateManifest({ ...base, strategy }).ok).toBe(false);
  });
  it('拒绝未知字段', () => {
    const r = validateManifest({ ...base, brainUrl: 'http://x' });
    expect(r.ok).toBe(false);
  });
  it('没有清单时策略为空对象', () => {
    expect(strategyDefaults(null)).toEqual({});
  });
});
