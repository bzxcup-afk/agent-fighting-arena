/** CrazyGames 试投版：角色名录类型与 5 关街机闯关阶梯（纯逻辑，方便单测） */

export interface CgFighterCard {
  id: string;
  nameEn: string;
  nameZh: string;
  model: string;
  taglineEn: string;
  taglineZh: string;
  /** 相对路径，例如 ./portraits/iron-tide.png */
  portrait: string;
  /** 相对路径目录，例如 ./fighters/iron-tide/ */
  base: string;
  files: string[];
  bossTier?: boolean;
}

export type CgMode = 'arcade' | 'vs_ai' | 'local_2p';

export interface ArcadeStageSpec {
  stageNum: number;
  totalStages: number;
  opponent: CgFighterCard;
  brain: string;
  delay: number;
  stageId: 'meridian-court' | 'lantern-quay';
  tierEn: string;
  tierZh: string;
}

/**
 * 为玩家所选角色生成 5 关渐进难度街机闯关路线：
 * - Stage 1-2：通用 AI（简单/标准，高延迟），让新手迅速上手打连招；
 * - Stage 3：通用 AI（压制风格，中等延迟）；
 * - Stage 4：精英 AI（对手自带模型 brain.js，稍高延迟）；
 * - Stage 5：Final Boss（高人气 Boss 自带模型 brain.js，标准 10 帧延迟，照水灯市决战）。
 */
export function buildArcadeLadder(roster: readonly CgFighterCard[], playerId: string): ArcadeStageSpec[] {
  const others = roster.filter(f => f.id !== playerId);
  if (!others.length) return [];

  const bosses = others.filter(f => f.bossTier);
  const regulars = others.filter(f => !f.bossTier);
  const finalBoss = bosses[0] ?? others[others.length - 1]!;
  const subBoss = bosses[1] ?? regulars[regulars.length - 1] ?? others[0]!;

  const pool = [...regulars, ...bosses].filter(f => f.id !== finalBoss.id && f.id !== subBoss.id);
  const pickAt = (i: number) => pool[i % Math.max(1, pool.length)] ?? others[i % others.length]!;

  const opponents: CgFighterCard[] = [
    pickAt(0),
    pickAt(1),
    pickAt(2),
    subBoss,
    finalBoss,
  ];

  const presets: Omit<ArcadeStageSpec, 'opponent' | 'totalStages'>[] = [
    { stageNum: 1, brain: 'generic:zoner', delay: 18, stageId: 'meridian-court', tierEn: 'Rookie AI', tierZh: '入门 AI' },
    { stageNum: 2, brain: 'generic:balanced', delay: 15, stageId: 'lantern-quay', tierEn: 'Fighter AI', tierZh: '进阶 AI' },
    { stageNum: 3, brain: 'generic:pressure', delay: 12, stageId: 'meridian-court', tierEn: 'Veteran AI', tierZh: '老手 AI' },
    { stageNum: 4, brain: 'self', delay: 13, stageId: 'meridian-court', tierEn: 'Model AI · Elite', tierZh: '大模型原生 AI · 精英' },
    { stageNum: 5, brain: 'self', delay: 10, stageId: 'lantern-quay', tierEn: 'FINAL BOSS · Model AI', tierZh: '最终 BOSS · 大模型原生 AI' },
  ];

  return presets.map((p, idx) => ({
    ...p,
    totalStages: presets.length,
    opponent: opponents[idx]!,
  }));
}
