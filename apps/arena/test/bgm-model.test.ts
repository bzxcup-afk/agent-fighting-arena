import { describe, expect, it } from 'vitest';
import { BATTLE_TRACKS, parseTrackIndex, wrapIndex } from '../src/bgm-model';

describe('背景音乐选曲记忆', () => {
  it('读回记下的序号', () => {
    expect(parseTrackIndex('0')).toBe(0);
    expect(parseTrackIndex('2')).toBe(2);
  });
  it('没记、记坏了、超出曲目数都回到第 1 首', () => {
    for (const raw of [null, '', 'abc', '-1', '1.5', String(BATTLE_TRACKS.length), '99']) expect(parseTrackIndex(raw)).toBe(0);
  });
  it('下一首在曲目表里循环', () => {
    expect(wrapIndex(BATTLE_TRACKS.length)).toBe(0);
    expect(wrapIndex(-1)).toBe(BATTLE_TRACKS.length - 1);
  });
  it('每首战斗曲都有曲名和 /bgm/ 下的地址', () => {
    for (const t of BATTLE_TRACKS) {
      expect(t.title).not.toBe('');
      expect(t.url).toMatch(/^\/bgm\/[\w-]+\.mp3$/);
    }
  });
});
