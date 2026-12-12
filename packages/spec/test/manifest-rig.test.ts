import { describe, it, expect } from 'vitest';
import { rigOf, validateManifest } from '../src/manifest';

const base = { specVersion: '0.3', name: 'x' };

describe('manifest 的视觉档位与静止姿态', () => {
  it('缺省为 standard + arms-down', () => {
    const r = validateManifest(base);
    expect(r.ok).toBe(true);
    expect(rigOf(r.manifest)).toEqual({ visualProfile: 'standard', restPose: 'arms-down' });
    expect(rigOf(null)).toEqual({ visualProfile: 'standard', restPose: 'arms-down' });
  });
  it('showcase + a-pose 合法', () => {
    const r = validateManifest({ ...base, visualProfile: 'showcase', restPose: 'a-pose' });
    expect(r.ok).toBe(true);
    expect(rigOf(r.manifest)).toEqual({ visualProfile: 'showcase', restPose: 'a-pose' });
  });
  it('a-pose 必须配 showcase', () => {
    const r = validateManifest({ ...base, restPose: 'a-pose' });
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.path).toBe('manifest.json#restPose');
  });
  it('未知取值报错', () => {
    expect(validateManifest({ ...base, visualProfile: 'ultra' }).ok).toBe(false);
    expect(validateManifest({ ...base, restPose: 't-pose' }).ok).toBe(false);
  });
});
