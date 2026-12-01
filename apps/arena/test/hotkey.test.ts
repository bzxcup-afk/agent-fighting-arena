import { describe, it, expect } from 'vitest';
import { shouldHandleHotkey } from '../src/hotkey';

const ev = (o: Record<string, unknown> = {}) => ({ ctrlKey: false, metaKey: false, altKey: false, repeat: false, target: { tagName: 'BODY' }, ...o });

describe('快捷键守卫', () => {
  it('普通按键放行', () => expect(shouldHandleHotkey(ev())).toBe(true));
  it('Ctrl / Cmd / Alt 组合（如 Ctrl+A 全选）不处理', () => {
    for (const k of ['ctrlKey', 'metaKey', 'altKey']) expect(shouldHandleHotkey(ev({ [k]: true }))).toBe(false);
  });
  it('按住不放（repeat）不处理，避免面板闪烁', () => expect(shouldHandleHotkey(ev({ repeat: true }))).toBe(false));
  it('焦点在输入框、下拉框、文本域时不处理；进度条（range）例外', () => {
    for (const tagName of ['INPUT', 'SELECT', 'TEXTAREA']) expect(shouldHandleHotkey(ev({ target: { tagName } }))).toBe(false);
    expect(shouldHandleHotkey(ev({ target: { tagName: 'INPUT', type: 'range' } }))).toBe(true);
  });
});
