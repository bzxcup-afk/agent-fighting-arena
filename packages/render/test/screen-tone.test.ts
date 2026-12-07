import { describe, it, expect } from 'vitest';
import { ImageProcessingConfiguration } from '@babylonjs/core';
import { ScreenTone } from '../src/screen-tone';

describe('ScreenTone', () => {
  it('闪白：曝光先升高，按帧线性回落到 1', () => {
    const ipc = new ImageProcessingConfiguration();
    const t = new ScreenTone(ipc);
    t.flash(4, 0.4);
    expect(ipc.exposure).toBeCloseTo(1.4);
    t.tick(); expect(ipc.exposure).toBeCloseTo(1.3);
    t.tick(); t.tick(); t.tick();
    expect(ipc.exposure).toBeCloseTo(1);
    t.tick();
    expect(ipc.exposure).toBeCloseTo(1);
  });

  it('暗屏保持到结束；与闪白叠加；弱的不覆盖强的', () => {
    const ipc = new ImageProcessingConfiguration();
    const t = new ScreenTone(ipc);
    t.dim(3, 0.5);
    expect(ipc.exposure).toBeCloseTo(0.5);
    t.flash(2, 0.2);
    expect(ipc.exposure).toBeCloseTo(0.7);
    t.flash(2, 0.1); // 更弱：忽略
    expect(ipc.exposure).toBeCloseTo(0.7);
    t.tick(); t.tick(); t.tick();
    expect(ipc.exposure).toBeCloseTo(1);
  });

  it('reset 立刻归零', () => {
    const ipc = new ImageProcessingConfiguration();
    const t = new ScreenTone(ipc);
    t.dim(30, 0.5); t.flash(8, 0.6);
    t.reset();
    expect(ipc.exposure).toBe(1);
    expect(t.exposure).toBe(1);
  });
  it('基础曝光不是 1 时，闪白叠在它上面，回落到基础曝光', () => {
    const ipc = new ImageProcessingConfiguration();
    const t = new ScreenTone(ipc, 1.1);
    expect(ipc.exposure).toBeCloseTo(1.1);
    t.flash(2, 0.4);
    expect(ipc.exposure).toBeCloseTo(1.5);
    t.tick(); t.tick();
    expect(ipc.exposure).toBeCloseTo(1.1);
    t.dim(1, 0.5);
    expect(ipc.exposure).toBeCloseTo(0.6);
    t.reset();
    expect(ipc.exposure).toBeCloseTo(1.1);
  });
});
