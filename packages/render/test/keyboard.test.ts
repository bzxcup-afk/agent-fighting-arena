import { describe, it, expect } from 'vitest';
import { BTN } from '@arena/sim';
import { KeyTracker, P1_KEYS, P2_KEYS, readInput } from '../src/keyboard';

const keys = (...c: string[]) => new Set(c);

describe('readInput：键位 → 小键盘方向 + 按键位掩码', () => {
  it('什么都不按是 5、无按键', () => {
    expect(readInput(keys(), P1_KEYS)).toEqual({ dir: 5, buttons: 0 });
  });
  it('P1 的 8 个方向', () => {
    expect(readInput(keys('KeyD'), P1_KEYS).dir).toBe(6);
    expect(readInput(keys('KeyA'), P1_KEYS).dir).toBe(4);
    expect(readInput(keys('KeyW'), P1_KEYS).dir).toBe(8);
    expect(readInput(keys('KeyS'), P1_KEYS).dir).toBe(2);
    expect(readInput(keys('KeyS', 'KeyA'), P1_KEYS).dir).toBe(1);
    expect(readInput(keys('KeyS', 'KeyD'), P1_KEYS).dir).toBe(3);
    expect(readInput(keys('KeyW', 'KeyA'), P1_KEYS).dir).toBe(7);
    expect(readInput(keys('KeyW', 'KeyD'), P1_KEYS).dir).toBe(9);
  });
  it('相反方向同时按互相抵消', () => {
    expect(readInput(keys('KeyA', 'KeyD'), P1_KEYS).dir).toBe(5);
    expect(readInput(keys('KeyW', 'KeyS', 'KeyD'), P1_KEYS).dir).toBe(6);
  });
  it('P1 的四个按键', () => {
    expect(readInput(keys('KeyJ', 'KeyK', 'KeyL', 'KeyU'), P1_KEYS).buttons).toBe(BTN.L | BTN.H | BTN.SP | BTN.G);
  });
  it('P2 用方向键，按键有小键盘和主键盘两套', () => {
    expect(readInput(keys('ArrowLeft', 'ArrowDown'), P2_KEYS).dir).toBe(1);
    expect(readInput(keys('Numpad1'), P2_KEYS).buttons).toBe(BTN.L);
    expect(readInput(keys('Period'), P2_KEYS).buttons).toBe(BTN.H);
    expect(readInput(keys('Slash', 'KeyM'), P2_KEYS).buttons).toBe(BTN.SP | BTN.G);
  });
  it('两名玩家的键互不干扰', () => {
    expect(readInput(keys('ArrowRight', 'Numpad1'), P1_KEYS)).toEqual({ dir: 5, buttons: 0 });
    expect(readInput(keys('KeyD', 'KeyJ'), P2_KEYS)).toEqual({ dir: 5, buttons: 0 });
  });
});

describe('KeyTracker', () => {
  it('只接管游戏键', () => {
    const t = new KeyTracker();
    expect(t.key('KeyJ', true)).toBe(true);
    expect(t.key('KeyQ', true)).toBe(false);
    expect(t.sample()).toEqual(keys('KeyJ'));
  });
  it('两次采样之间按下又松开的键，下一次采样仍能看到一次', () => {
    const t = new KeyTracker();
    t.key('KeyJ', true);
    t.key('KeyJ', false);
    expect(t.sample().has('KeyJ')).toBe(true);
    expect(t.sample().has('KeyJ')).toBe(false);
  });
  it('按住的键每次采样都在', () => {
    const t = new KeyTracker();
    t.key('KeyD', true);
    t.sample();
    expect(t.sample().has('KeyD')).toBe(true);
  });
  it('clear 清空按住和点按（窗口失焦时用）', () => {
    const t = new KeyTracker();
    t.key('KeyD', true);
    t.clear();
    expect(t.sample().size).toBe(0);
  });
});
