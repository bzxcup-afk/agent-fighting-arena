import { describe, expect, it } from 'vitest';
import { P1_KEYS, P2_KEYS } from '@arena/render';
import { controlRows, controlsTableHtml, helpHtml, keyLabel } from '../src/controls';

describe('操作说明', () => {
  it('键名：字母、小键盘、符号、方向键', () => {
    expect(keyLabel('KeyJ')).toBe('J');
    expect(keyLabel('Numpad3')).toBe('小键盘 3');
    expect(keyLabel('Slash')).toBe('/');
    expect(keyLabel('ArrowLeft')).toBe('←');
  });

  it('按键取自真实键位表；投不是防御；超必杀是重 + 必杀', () => {
    const rows = Object.fromEntries(controlRows(P1_KEYS, P2_KEYS).map(r => [r.action, r]));
    expect(rows['轻攻击']!.p1).toBe('J');
    expect(rows['投']!.p1).toBe('U');
    expect(rows['投']!.p2).toBe('小键盘 0（或 M）');
    expect(rows['超必杀']!.p1).toBe('K + L');
    expect(rows['超必杀']!.p2).toBe('小键盘 2 + 小键盘 3');
    expect(rows['防御']!.p1).toBe('按住后');
    expect(rows['移动']!.p1).toBe('WASD');
    expect(rows['移动']!.p2).toBe('方向键');
  });

  it('对战面板和底部提示都写明超必杀和防御方法，没有"U 防御"', () => {
    const table = controlsTableHtml(P1_KEYS, P2_KEYS);
    const help = helpHtml(P1_KEYS, P2_KEYS);
    for (const h of [table, help]) {
      expect(h).toContain('超必杀');
      expect(h).not.toContain('U 防御');
    }
    expect(help).toContain('小键盘 1 轻 · 2 重 · 3 必杀 · 0 投');
    expect(help).toContain('（或 , . / M）');
    expect(help).toContain('重 + 必杀同时按');
  });
});
