/** 背景音乐曲目表和记住选曲用的纯函数（不碰 DOM / localStorage，方便测试） */

export interface Track { url: string; title: string }

export const LOBBY_TRACK: Track = { url: '/bgm/character_select_lobby.mp3', title: 'Character Select Lobby' };
export const BATTLE_TRACKS: readonly Track[] = [
  { url: '/bgm/meridian_court_cyber_dojo.mp3', title: 'Meridian Court · Cyber Dojo' },
  { url: '/bgm/neon_overdrive_rush.mp3', title: 'Neon Overdrive Rush' },
  { url: '/bgm/crimson_boss_showdown.mp3', title: 'Crimson Boss Showdown' },
];

/** localStorage 里记的战斗曲序号；没记、记坏了、超出范围都回到第 1 首 */
export function parseTrackIndex(raw: string | null, n: number = BATTLE_TRACKS.length): number {
  if (raw === null || !/^\d+$/.test(raw)) return 0;
  const i = Number(raw);
  return i < n ? i : 0;
}

export const wrapIndex = (i: number, n: number = BATTLE_TRACKS.length): number => ((i % n) + n) % n;
