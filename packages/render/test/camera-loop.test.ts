import { describe, it, expect } from 'vitest';
import { createWorld, RULES } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { CAMERA, frameCamera, koFrame, shakeOffset } from '../src/camera';
import { FixedStep, interpPos, snapPositions } from '../src/loop';

const halfWidth = (dist: number) => dist * Math.tan(CAMERA.fov / 2) * CAMERA.aspect;

describe('frameCamera', () => {
  it('镜头对准双方中点', () => {
    expect(frameCamera(-1500, 1500).x).toBeCloseTo(0);
    expect(frameCamera(1000, 3000).x).toBeCloseTo(2);
  });
  it('距离越远镜头拉得越远，但有上下限', () => {
    const near = frameCamera(-200, 200).dist;
    const mid = frameCamera(-3500, 3500).dist;
    const far = frameCamera(-5000, 5000).dist;
    expect(near).toBe(CAMERA.minDist);
    expect(mid).toBeGreaterThan(near);
    expect(far).toBeGreaterThan(mid);
    expect(far).toBeLessThanOrEqual(CAMERA.maxDist);
  });
  it('双方站在舞台两端时，两人身体（各留 1 m）都在画面内', () => {
    const c = frameCamera(-RULES.stageHalf, RULES.stageHalf);
    expect(RULES.stageHalf / 1000 + 1).toBeLessThanOrEqual(halfWidth(c.dist));
  });
});

describe('shakeOffset', () => {
  it('没有打击停顿就不震', () => {
    expect(shakeOffset(0, 7)).toBe(0);
  });
  it('停顿期间左右交替，越久越大', () => {
    expect(Math.sign(shakeOffset(8, 1))).toBe(-Math.sign(shakeOffset(8, 2)));
    expect(Math.abs(shakeOffset(8, 1))).toBeGreaterThan(Math.abs(shakeOffset(2, 1)));
  });
});

describe('FixedStep', () => {
  it('每 1/60 秒推进一个模拟帧，余数留给插值', () => {
    const c = new FixedStep();
    expect(c.advance(1000 / 60).steps).toBe(1);
    const a = c.advance(8);
    expect(a.steps).toBe(0);
    expect(a.alpha).toBeCloseTo(0.48, 2);
    expect(c.advance(9).steps).toBe(1);
  });
  it('144 Hz 显示时大约每 2.4 帧推进一次', () => {
    const c = new FixedStep();
    let steps = 0;
    for (let i = 0; i < 144; i++) steps += c.advance(1000 / 144).steps;
    expect(steps).toBeGreaterThanOrEqual(59);
    expect(steps).toBeLessThanOrEqual(60);
  });
  it('切后台回来最多追 5 帧，积压的时间直接丢弃', () => {
    const c = new FixedStep();
    expect(c.advance(2000)).toEqual({ steps: 5, alpha: 0 });
    expect(c.advance(1).steps).toBe(0);
  });
  it('60 Hz 显示的帧间隔有零点几毫秒抖动时，每帧仍然正好推进 1 步', () => {
    const c = new FixedStep();
    const jitter = [16.5, 16.8, 16.6, 16.75, 16.4, 16.9, 16.55, 16.7];
    for (let i = 0; i < 240; i++) expect(c.advance(jitter[i % jitter.length]!).steps, `第 ${i} 帧`).toBe(1);
  });
  it('120 Hz 显示仍按真实时间推进（每两帧 1 步）', () => {
    const c = new FixedStep();
    let steps = 0;
    for (let i = 0; i < 120; i++) steps += c.advance(1000 / 120).steps;
    expect(steps).toBeGreaterThanOrEqual(59);
    expect(steps).toBeLessThanOrEqual(60);
  });
  it('负的时间差当作 0', () => {
    expect(new FixedStep().advance(-50)).toEqual({ steps: 0, alpha: 0 });
  });
});

describe('interpPos', () => {
  const w = () => createWorld(makeTestFighter('a'), makeTestFighter('b'));
  it('在上一帧和当前帧之间线性插值', () => {
    const world = w();
    const prev = snapPositions(world);
    world.fighters[0].x += 40;
    expect(interpPos(prev, world, 0, 0.5)).toEqual([-1480, 0]);
  });
  it('没有上一帧快照时用当前位置', () => {
    const world = w();
    expect(interpPos(null, world, 1, 0.3)).toEqual([1500, 0]);
  });
  it('瞬移（新一局回到起点）不插值', () => {
    const world = w();
    world.fighters[0].x = 4000;
    const prev = snapPositions(world);
    world.fighters[0].x = -1500;
    expect(interpPos(prev, world, 0, 0.5)).toEqual([-1500, 0]);
  });
  it('震屏幅度随强度放大；停顿结束为 0', () => {
    expect(Math.abs(shakeOffset(8, 1, 2))).toBeCloseTo(2 * Math.abs(shakeOffset(8, 1, 1)), 6);
    expect(shakeOffset(0, 1, 2)).toBe(0);
    expect(shakeOffset(8, 1)).toBe(shakeOffset(8, 1, 1)); // 默认强度不变
  });
  it('KO 特写：镜头向输家靠近、拉近；k=0 不变', () => {
    const base = { x: 2, dist: 8 };
    expect(koFrame(base, 4, 0)).toEqual(base);
    const full = koFrame(base, 4, 1);
    expect(full.x).toBeCloseTo(2 + 0.6 * 2, 6);
    expect(full.dist).toBeCloseTo(8 * 0.7, 6);
  });
});
