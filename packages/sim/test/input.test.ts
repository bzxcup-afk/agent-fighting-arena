import { describe, it, expect } from 'vitest';
import { relDir, newInputState, feedInput, available, consume, BTN } from '../src/input';
import { share, idiv } from '../src/math';

describe('relDir', () => {
  it('朝右时不变，朝左时左右镜像', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => relDir(d, 1))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => relDir(d, -1))).toEqual([3, 2, 1, 6, 5, 4, 9, 8, 7]);
  });
});

describe('按键缓冲', () => {
  it('按下后 5 个有效帧内可用，过期后不可用', () => {
    const s = newInputState();
    feedInput(s, { dir: 5, buttons: BTN.L }, 1, 10);
    expect(available(s, 'L', 10)).toBe(true);
    expect(available(s, 'L', 14)).toBe(true);
    expect(available(s, 'L', 15)).toBe(false);
  });
  it('持续按住不会产生新的按下', () => {
    const s = newInputState();
    feedInput(s, { dir: 5, buttons: BTN.L }, 1, 10);
    consume(s, 'L');
    feedInput(s, { dir: 5, buttons: BTN.L }, 1, 11);
    expect(available(s, 'L', 11)).toBe(false);
  });
  it('消费后不可再用，再按一次又可以用', () => {
    const s = newInputState();
    feedInput(s, { dir: 5, buttons: BTN.H }, 1, 1);
    consume(s, 'H');
    expect(available(s, 'H', 1)).toBe(false);
    feedInput(s, { dir: 5, buttons: 0 }, 1, 2);
    feedInput(s, { dir: 5, buttons: BTN.H }, 1, 3);
    expect(available(s, 'H', 3)).toBe(true);
  });
});

describe('冲刺识别', () => {
  it('10 帧内 前-松-前 识别为前冲', () => {
    const s = newInputState();
    feedInput(s, { dir: 6, buttons: 0 }, 1, 1);
    feedInput(s, { dir: 5, buttons: 0 }, 1, 2);
    feedInput(s, { dir: 6, buttons: 0 }, 1, 3);
    expect(s.dash).toBe(6);
  });
  it('间隔超过 10 帧不算冲刺', () => {
    const s = newInputState();
    feedInput(s, { dir: 6, buttons: 0 }, 1, 1);
    feedInput(s, { dir: 5, buttons: 0 }, 1, 2);
    feedInput(s, { dir: 6, buttons: 0 }, 1, 20);
    expect(s.dash).toBe(0);
  });
  it('朝左时，屏幕左方向的双击是前冲', () => {
    const s = newInputState();
    feedInput(s, { dir: 4, buttons: 0 }, -1, 1);
    feedInput(s, { dir: 5, buttons: 0 }, -1, 2);
    feedInput(s, { dir: 4, buttons: 0 }, -1, 3);
    expect(s.dash).toBe(6);
  });
});

describe('整数工具', () => {
  it('share 的各份之和精确等于总量', () => {
    let sum = 0;
    for (let k = 1; k <= 13; k++) sum += share(1500, 13, k);
    expect(sum).toBe(1500);
  });
  it('idiv 向零截断', () => {
    expect(idiv(7, 2)).toBe(3);
    expect(idiv(-7, 2)).toBe(-3);
  });
});
