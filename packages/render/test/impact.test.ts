import { describe, it, expect } from 'vitest';
import { createWorld, startMove, type Projectile } from '@arena/sim';
import { EXTRA_MOVES, makeTestFighter } from '@arena/spec/testing';
import { impactOf, impactShake, snapshot, SuperCue, superCamera } from '../src/impact';
import { reactionPose } from '../src/presentation';

function world() { return createWorld(makeTestFighter('a'), makeTestFighter('b')); }
const hit = { type: 'hit', attacker: 0, slot: '5H', damage: 90, counter: false, combo: 1 } as const;

describe('按模拟事件生成演出', () => {
  it('只在指令投成立时扣合，普通投和拆投保持原样，不额外震屏', () => {
    const w = createWorld(makeTestFighter('a'), makeTestFighter('b', { '2SP': EXTRA_MOVES.cgrab }));
    const grab = impactOf(w, { ...hit, attacker: 1, slot: '2SP' }, 0)!;
    expect(grab).toMatchObject({ kind: 'command_grab', owner: 0, dir: -1 });
    expect(impactShake([grab], w.frame, 6, 16/9)).toBe(0);
    expect(impactOf(w, { ...hit, slot: 'throw' }, 0)?.kind).toBe('throw');
    expect(impactOf(w, { type: 'throw_tech' }, 0)).toBeNull();
    expect(impactOf(w, { type: 'danger', side: 1, slot: '2SP' }, 0)).toBeNull();
  });
  it('唯一道具按前帧速度外推，重叠道具回退身躯', () => {
    const w = world();
    const p: Projectile = { owner: 0, slot: '5H', x: 1190, y: 720, vx: 80, r: 100, life: 8, cooldown: 0, hits: 1 };
    const e = { ...hit, detail: { mf: 0, projectile: true, via: 'box', circle: -1 } } as const;
    w.projectiles.push(p);
    const prev = snapshot(w);
    w.projectiles.push({...p, x: 1240});
    expect(impactOf(w, e, 0, prev)).toMatchObject({ x:1270, y:720, source:'trajectory' });
    expect(impactOf(w, e, 0, snapshot(w))).toMatchObject({ x:1500, y:1100, source:'body' });
  });
  it('只有上升击飞才上扬，挥空惩罚用独立标识', () => {
    const w = world(), f = w.fighters[1];
    f.y = 500;
    expect(impactOf(w, hit, 0)).toMatchObject({airborne:true,upward:false});
    f.mode = 'launched'; f.vy = 45;
    expect(impactOf(w, {...hit,counter:true,whiff:true}, 1)).toMatchObject({kind:'counter',whiff:true,upward:true});
  });
  it('宽度成比例，换血不叠加，末步归零，防住无震', () => {
    const w = world(), e = impactOf(w,hit,0)!;
    const guard = impactOf(w,{type:'block',slot:'5H',chip:0,attacker:0},1)!;
    const x = impactShake([e],0,5.5,16/9);
    expect(impactShake([e,e],0,11,16/9)).toBeCloseTo(2*x);
    expect(impactShake([{...e, muted:true}],0,5.5,16/9)).toBeCloseTo(.6*x);
    expect(impactShake([e],4,11,16/9)).toBe(0);
    expect(impactShake([guard],0,11,16/9)).toBe(0);
  });
  it('站立后仰分级，浮空接管', () => {
    const w = world(), f = w.fighters[1];
    f.mode = 'hitstun'; f.dur = 60;
    for (const [tier, angle] of [['light',5],['heavy',11],['counter',15],['super',15]] as const) {
      expect(reactionPose(w,1,{tier,frame:1,mode:'hitstun'}).tilt).toBeCloseTo(angle*Math.PI/180);
    }
    f.mode = 'launched';
    expect(reactionPose(w,1,{tier:'heavy',frame:1,mode:'hitstun'})).toEqual(reactionPose(w,1));
  });
});

describe('超杀动作帧与模拟步', () => {
  function setup(startup: number) {
    const w = world(), f = w.fighters[0], cue = new SuperCue();
    startMove(f,'super');
    f.def.moves.super!.startup = startup;
    const at = (mf: number) => { f.mf = mf; return cue.step(w,0); };
    return {w, f, cue, at};
  }
  it('短前摇只高亮，首有效帧只释放一次', () => {
    const {cue,at} = setup(3);
    at(1); expect(cue.charging).toBe(true);
    expect([cue.dim,cue.zoom]).toEqual([0,0]);
    expect(at(4)).toBe(true); expect(at(4)).toBe(false);
  });
  it('长前摇按 mf 渐暗，18 帧退镜，4 步后解除曝光', () => {
    const {cue,at} = setup(26);
    at(1); expect(cue.dim).toBeCloseTo(.22/3);
    at(3); expect(cue.dim).toBeCloseTo(.22);
    for (let i=0;i<20;i++) at(3);
    expect(cue.zoom).toBeCloseTo(.08);
    at(18); expect(cue.zoom).toBe(0);
    at(19); at(20); at(21);
    expect(cue.dim).toBe(0); expect(cue.charging).toBe(true);
  });
  it('打断两步退出，取消和 KO 立即让出取景', () => {
    for (const mode of ['hitstun','attack','ko'] as const) {
      const {cue,at,f,w} = setup(12);
      at(3); f.mode = mode; f.move = mode === 'attack' ? '5L' : null;
      if (mode === 'ko') w.phase = 'roundEnd';
      at(4);
      if (mode === 'hitstun') { expect(cue.dim).toBeCloseTo(.11); at(5); }
      expect([cue.dim,cue.zoom]).toEqual([0,0]);
    }
  });
  it('弹体生成才播放释放音，停顿和延迟命中不重复推镜', () => {
    const {cue,at,w,f} = setup(12);
    Object.assign(f.def.moves.super!, {block:'projectile', spawn:{frame:13,x:500,y:1000}});
    at(3);
    w.projectiles.push({owner:0,slot:'super',x:500,y:1000,vx:50,r:100,life:80,hits:1,cooldown:0});
    expect(at(13)).toBe(true);
    expect(at(13)).toBe(false);
    expect(cue.zoom).toBe(0);
    f.mode = 'stand'; f.move = null;
    w.projectiles = [];
    w.events = [{...hit,slot:'super',detail:{mf:0,circle:-1,via:'box',projectile:true}}];
    expect(at(0)).toBe(false);
    expect(cue.charging).toBe(false);
    expect(cue.zoom).toBe(0);
  });
  it('双超、边缘都不推近，贴身可以推近', () => {
    const {cue,at} = setup(12);
    at(3);
    const base = {x:0,dist:5.5};
    expect(superCamera(base,[cue,cue],[-.5,.5],1.6)).toEqual(base);
    expect(superCamera(base,[cue,new SuperCue()],[-4,4],1.6)).toEqual(base);
    expect(superCamera(base,[cue,new SuperCue()],[-.5,.5],1.6).dist).toBeCloseTo(5.06);
  });
});
