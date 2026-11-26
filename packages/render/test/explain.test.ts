import { describe, it, expect } from 'vitest';
import { createWorld, type SimEvent } from '@arena/sim';
import { EXTRA_MOVES, makeTestFighter } from '@arena/spec/testing';
import { explain } from '../src/explain';

const N: [string, string] = ['甲', '乙'];
const W = () => createWorld(makeTestFighter('a', { '2SP': EXTRA_MOVES.cgrab }), makeTestFighter('b'));
const text = (x: { title: string; lines: string[] }) => [x.title, ...x.lines].join('\n');

describe('explain', () => {
  it('近身命中：招式帧、生效段第几帧、部位、受击框、伤害', () => {
    const w = W();
    const m = w.fighters[0].def.moves['5H']!;
    const e: SimEvent = { type: 'hit', attacker: 0, slot: '5H', damage: 100, counter: false, combo: 1, detail: { mf: m.startup + 2, circle: 0, via: 'box', projectile: false } };
    const x = explain(e, 120, w, N);
    expect(x.frame).toBe(120);
    expect(x.title).toBe('甲 的 5H 命中 乙');
    expect(text(x)).toContain(`招式第 ${m.startup + 2} 帧（生效段第 2 帧，共 ${m.active} 帧）`);
    expect(text(x)).toContain('攻击部位：foreArm_R → hand_R（第 1 个攻击圆');
    expect(text(x)).toContain('碰到对方的受击框');
    expect(text(x)).toContain('伤害 100');
  });
  it('受击延伸、反击、连段递减', () => {
    const w = W();
    const e: SimEvent = { type: 'hit', attacker: 1, slot: '5L', damage: 30, counter: true, combo: 3, detail: { mf: 9, circle: 0, via: 'ext', projectile: false } };
    const s = text(explain(e, 10, w, N));
    expect(s).toContain('受击延伸');
    expect(s).toContain('反击：对方正处于前摇，伤害 +20%，受击硬直 +4 帧');
    expect(s).toContain('连段第 3 段：伤害按 80% 计算');
  });
  it('飞行道具与增益', () => {
    const w = W();
    w.fighters[1].buff = { kind: 'damage', pct: 115, left: 100 };
    const e: SimEvent = { type: 'hit', attacker: 1, slot: '5SP', damage: 69, counter: false, combo: 1, detail: { mf: 0, circle: -1, via: 'box', projectile: true } };
    const s = text(explain(e, 10, w, N));
    expect(s).toContain('飞行道具命中');
    expect(s).toContain('攻击增益 115%');
  });
  it('普通投、指令投、被防、当身、危险信号', () => {
    const w = W();
    expect(text(explain({ type: 'hit', attacker: 0, slot: 'throw', damage: 120, counter: false, combo: 1 }, 1, w, N))).toContain('可以在 7 帧内按 G 拆投');
    expect(text(explain({ type: 'hit', attacker: 0, slot: '2SP', damage: 150, counter: false, combo: 1 }, 1, w, N))).toContain('不能防御、不能拆投');
    const b = explain({ type: 'block', attacker: 0, slot: '6SP', chip: 9, detail: { mf: 20, circle: 0, via: 'box', projectile: false } }, 1, w, N);
    expect(b.title).toBe('乙 防住了 甲 的 6SP');
    expect(text(b)).toContain('削血 9');
    expect(explain({ type: 'counter_catch', side: 1, slot: '5SP' }, 1, w, N).title).toBe('乙 的 5SP 当身成立');
    expect(explain({ type: 'danger', side: 0, slot: '2SP' }, 1, w, N).title).toBe('甲 发动指令投 2SP');
  });
  it('局与比赛结束', () => {
    const w = W();
    expect(text(explain({ type: 'round_end', winner: 0, reason: 'ko' }, 1, w, N))).toContain('KO，甲 获胜');
    expect(text(explain({ type: 'round_end', winner: null, reason: 'time' }, 1, w, N))).toContain('时间到，平局');
    expect(explain({ type: 'match_end', winner: 1 }, 1, w, N).title).toBe('比赛结束：乙 获胜');
  });
});
