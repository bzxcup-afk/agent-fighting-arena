import { describe, it, expect } from 'vitest';
import { stageAmbient } from '../src/stage-catalog';

describe('stageAmbient', () => {
  it('两座默认场景都有粒子配置', () => {
    expect(stageAmbient('meridian-court')?.kind).toBeTruthy();
    expect(stageAmbient('lantern-quay')?.kind).toBeTruthy();
  });
  it('练习台、未知场景、减少动态效果时没有粒子', () => {
    expect(stageAmbient('practice')).toBeNull();
    expect(stageAmbient('no-such-stage')).toBeNull();
    expect(stageAmbient('lantern-quay', { reducedMotion: true })).toBeNull();
  });
  it('无参数时跟随默认场景', () => {
    expect(stageAmbient(null)).toEqual(stageAmbient('meridian-court'));
  });
});
