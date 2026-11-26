import type { HitDetail, SimEvent, World } from '@arena/sim';
import type { CompiledMove } from '@arena/spec';

export interface Explanation { frame: number; title: string; lines: string[] }

const GUARD = { high: '上段', mid: '中段', low: '下段' } as const;

function detailLines(m: CompiledMove, d: HitDetail | undefined): string[] {
  if (!d) return [];
  if (d.projectile) return ['飞行道具命中'];
  const out = [`招式第 ${d.mf} 帧（生效段第 ${d.mf - m.startup} 帧，共 ${m.active} 帧）`];
  if (d.circle >= 0) {
    const k = d.mf - m.startup - 1;
    const c = m.hit[k]?.[d.circle];
    const pi = m.parts?.[k]?.[d.circle] ?? (m.attackParts.length === 1 ? 0 : undefined);
    const part = pi !== undefined ? m.attackParts[pi] : undefined;
    const tail = `第 ${d.circle + 1} 个攻击圆${c ? `，半径 ${c.r} u` : ''}`;
    out.push(part ? `攻击部位：${part.from} → ${part.to}（${tail}）` : `攻击圆：${tail}`);
  }
  out.push(d.via === 'ext' ? '碰到的是对方出招时伸出的部位（受击延伸），不是身体' : '碰到对方的受击框');
  return out;
}

export function explain(e: SimEvent, frame: number, w: World, names: [string, string]): Explanation {
  const ex = (title: string, lines: string[] = []): Explanation => ({ frame, title, lines });
  switch (e.type) {
    case 'hit': {
      const an = names[e.attacker];
      const dn = names[1 - e.attacker]!;
      if (e.slot === 'throw') return ex(`${an} 投技命中 ${dn}`, ['普通投：不能防御，被投方可以在 7 帧内按 G 拆投', `伤害 ${e.damage}，对手硬倒地`]);
      const A = w.fighters[e.attacker];
      const D = w.fighters[1 - e.attacker]!;
      const m = A.def.moves[e.slot]!;
      if (m.block === 'command_grab') return ex(`${an} 的 ${e.slot} 指令投成立`, ['指令投：不能防御、不能拆投', `伤害 ${e.damage}，对手硬倒地`]);
      const lines = detailLines(m, e.detail);
      if (e.counter) lines.push('反击：对方正处于前摇，伤害 +20%，受击硬直 +4 帧');
      if (e.combo >= 2) lines.push(`连段第 ${e.combo} 段：伤害按 ${Math.max(30, 100 - 10 * (e.combo - 1))}% 计算`);
      if (A.buff?.kind === 'damage') lines.push(`攻击增益 ${A.buff.pct}%`);
      if (D.buff?.kind === 'defense') lines.push(`对方防御增益 ${D.buff.pct}%`);
      if (D.mode === 'launched') lines.push('对方被打上浮空');
      else if (m.knockdown === 'soft' || m.knockdown === 'hard') lines.push(m.knockdown === 'soft' ? '软倒地' : '硬倒地');
      lines.push(`伤害 ${e.damage}`);
      return ex(`${an} 的 ${e.slot} 命中 ${dn}`, lines);
    }
    case 'block': {
      const an = names[e.attacker];
      const dn = names[1 - e.attacker]!;
      const m = w.fighters[e.attacker].def.moves[e.slot]!;
      const D = w.fighters[1 - e.attacker]!;
      const lines = [`${GUARD[m.guard]}攻击，${D.crouching ? '蹲防' : '立防'}挡住`];
      if (e.chip > 0) lines.push(`必杀技被防：削血 ${e.chip}`);
      lines.push(...detailLines(m, e.detail));
      return ex(`${dn} 防住了 ${an} 的 ${e.slot}`, lines);
    }
    case 'counter_catch':
      return ex(`${names[e.side]} 的 ${e.slot} 当身成立`, ['接住了对手的近身打击，这一击作废', '随后打出反击']);
    case 'danger':
      return ex(`${names[e.side]} 发动指令投 ${e.slot}`, ['危险：不能防御、不能拆投，只能躲开或打断前摇']);
    case 'throw_tech':
      return ex('拆投', ['双方同时投或被投方及时按 G：双方弹开']);
    case 'round_end':
      return ex(`第 ${w.round} 局结束`, [`${e.reason === 'ko' ? 'KO' : '时间到'}，${e.winner === null ? '平局' : `${names[e.winner]} 获胜`}`]);
    case 'match_end':
      return ex(`比赛结束：${e.winner === null ? '平局' : `${names[e.winner]} 获胜`}`);
  }
}
