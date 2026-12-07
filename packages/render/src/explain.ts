import { formatText, type Translate } from './text';
import type { HitDetail, SimEvent, World } from '@arena/sim';
import type { CompiledMove } from '@arena/spec';

export interface Explanation { frame: number; title: string; lines: string[] }

const GUARD = { high: '上段', mid: '中段', low: '下段' } as const;

function detailLines(m: CompiledMove, d: HitDetail | undefined, t: Translate): string[] {
  if (!d) return [];
  if (d.projectile) return [t("飞行道具命中")];
  const out = [t("招式第 {0} 帧（生效段第 {1} 帧，共 {2} 帧）", d.mf, d.mf - m.startup, m.active)];
  if (d.circle >= 0) {
    const k = d.mf - m.startup - 1;
    const c = m.hit[k]?.[d.circle];
    const pi = m.parts?.[k]?.[d.circle] ?? (m.attackParts.length === 1 ? 0 : undefined);
    const part = pi !== undefined ? m.attackParts[pi] : undefined;
    const tail = t("第 {0} 个攻击圆{1}", d.circle + 1, c ? t("，半径 {0} u", c.r) : '');
    out.push(part ? t("攻击部位：{0} → {1}（{2}）", part.from, part.to, tail) : t("攻击圆：{0}", tail));
  }
  out.push(d.via === 'ext' ? t("碰到的是对方出招时伸出的部位（受击延伸），不是身体") : t("碰到对方的受击框"));
  return out;
}

export function explain(e: SimEvent, frame: number, w: World, names: [string, string], t: Translate = formatText): Explanation {
  const ex = (title: string, lines: string[] = []): Explanation => ({ frame, title, lines });
  switch (e.type) {
    case 'hit': {
      const an = names[e.attacker];
      const dn = names[1 - e.attacker]!;
      if (e.slot === 'throw') return ex(t("{0} 投技命中 {1}", an, dn), [t("普通投：不能防御，被投方可以在 7 帧内按 G 拆投"), t("伤害 {0}，对手硬倒地", e.damage)]);
      const A = w.fighters[e.attacker];
      const D = w.fighters[1 - e.attacker]!;
      const m = A.def.moves[e.slot]!;
      if (m.block === 'command_grab') return ex(t("{0} 的 {1} 指令投成立", an, e.slot), [t("指令投：不能防御、不能拆投"), t("伤害 {0}，对手硬倒地", e.damage)]);
      const lines = detailLines(m, e.detail, t);
      if (e.counter) lines.push(t("反击：对方正处于前摇，伤害 +20%，受击硬直 +4 帧"));
      if (e.combo >= 2) lines.push(t("连段第 {0} 段：伤害按 {1}% 计算", e.combo, Math.max(30, 100 - 10 * (e.combo - 1))));
      if (A.buff?.kind === 'damage') lines.push(t("攻击增益 {0}%", A.buff.pct));
      if (D.buff?.kind === 'defense') lines.push(t("对方防御增益 {0}%", D.buff.pct));
      if (D.mode === 'launched') lines.push(t("对方被打上浮空"));
      else if (m.knockdown === 'soft' || m.knockdown === 'hard') lines.push(m.knockdown === 'soft' ? t("软倒地") : t("硬倒地"));
      lines.push(t("伤害 {0}", e.damage));
      return ex(t("{0} 的 {1} 命中 {2}", an, e.slot, dn), lines);
    }
    case 'block': {
      const an = names[e.attacker];
      const dn = names[1 - e.attacker]!;
      const m = w.fighters[e.attacker].def.moves[e.slot]!;
      const D = w.fighters[1 - e.attacker]!;
      const lines = [t("{0}攻击，{1}挡住", t(GUARD[m.guard]), D.crouching ? t("蹲防") : t("立防"))];
      if (e.chip > 0) lines.push(t("必杀技被防：削血 {0}", e.chip));
      lines.push(...detailLines(m, e.detail, t));
      return ex(t("{0} 防住了 {1} 的 {2}", dn, an, e.slot), lines);
    }
    case 'counter_catch':
      return ex(t("{0} 的 {1} 当身成立", names[e.side], e.slot), [t("接住了对手的近身打击，这一击作废"), t("随后打出反击")]);
    case 'danger':
      return ex(t("{0} 发动指令投 {1}", names[e.side], e.slot), [t("危险：不能防御、不能拆投，只能躲开或打断前摇")]);
    case 'pushblock':
      return ex(t("{0} 推防", names[e.side]));
    case 'throw_tech':
      return ex(t("拆投"), [t("双方同时投或被投方及时按 G：双方弹开")]);
    case 'round_end':
      return ex(t("第 {0} 局结束", w.round), [
        t("{0}，{1}", e.reason === 'ko' ? 'KO' : t("时间到"), e.winner === null ? t("平局") : t("{0} 获胜", names[e.winner])),
      ]);
    case 'match_end':
      return ex(t("比赛结束：{0}", e.winner === null ? t("平局") : t("{0} 获胜", names[e.winner])));
  }
}
