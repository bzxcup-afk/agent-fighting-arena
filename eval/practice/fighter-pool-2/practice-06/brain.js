// 沉钟 · 砚九。输入方向相对面向，战术只读取公开招式表和带延迟的观测。
let own, their, enemyWave, enemyAntiAir;

export function init(info) {
  own = info.self.moves;
  their = info.opponent.moves;
  enemyWave = Object.values(their).find(m => m.projectile);
  enemyAntiAir = Object.values(their).some(m => m.block === 'anti_air' && m.invuln);
}

const dir = n => ({dir:n, buttons:[]});
const use = slot => own[slot].input;
const grab = {dir:5, buttons:['G']};
const clamp = (n, a, b) => Math.max(a, Math.min(n,b));

function phaseTime(f, move) {
  if (!move || !f.phase) return 0;
  if (f.phase === 'startup') return f.phaseFrame;
  return f.phaseFrame + move.startup + (f.phase === 'recovery' ? move.active : 0);
}

function incoming(obs) {
  let t = 999, crest = 9999, jumpTime = 999;
  for (const p of obs.projectiles) {
    if (p.mine || !p.vx) continue;
    const rel = (obs.self.x-p.x)/p.vx - obs.delay;
    const reach = (p.r+obs.self.body.hurtW*.5)/Math.abs(p.vx);
    if (rel >= -reach && p.y-p.r < obs.self.body.hurtH && rel-reach < t) {
      t = Math.max(0,rel-reach);
      crest = p.y+p.r;
      jumpTime = t*Math.abs(p.vx)/(Math.abs(p.vx)+50);
    }
  }
  return {t,crest,jumpTime};
}

function choose(obs, mem, strategy, rng) {
  const s=obs.self, o=obs.opponent, lag=obs.delay;
  const m=their[o.move];
  const guard=o.air || (m && m.guard === 'high') ? 4 : 1;
  if (mem.round !== obs.round || obs.frame < mem.frame) {
    mem.round=obs.round;
    mem.lastX=o.x;
    mem.speed=0;
    mem.lastHP=s.hp;
    mem.lastMeter=s.meter;
    mem.affirm=-100;
    mem.lastMove='';
    mem.waveSlot=enemyWave ? enemyWave.slot : null;

  }
  const vx=clamp(o.x-mem.lastX,-130,130);
  mem.speed=.6*mem.speed+.4*vx;
  mem.lastX=o.x;
  mem.frame=obs.frame;
  if (s.move !== mem.lastMove) mem.affirm=-100;
  if (s.move && s.hp === mem.lastHP && (s.meter > mem.lastMeter ||
      (s.phase==='active' && s.phaseFrame === mem.lastPhase && mem.lastMove===s.move))) mem.affirm=obs.frame;
  mem.lastMove=s.move; mem.lastPhase=s.phaseFrame; mem.lastMeter=s.meter; mem.lastHP=s.hp;
  const d=Math.abs(o.x-s.x);
  const toward=mem.speed*s.facing;
  const dist=clamp(d + toward*lag,360,10000);
  const fast=phaseTime(o,m);
  const current=fast+lag;
  const lock=m && fast ? Math.max(0,m.total-current) : 0;
  if (m && m.projectile && o.phase!=='recovery') mem.waveSlot=m.slot;
  const wave=their[mem.waveSlot] || enemyWave;
  const projGuard=wave && wave.guard==='high' ? 4 : 1;
  const incomingWave=incoming(obs);
  const shot=incomingWave.t;
  const bodyR=o.body.hurtW*.5;
  const reach=own['2SP'].reach+bodyR-55;
  const throwRange=s.body.throwRange;
  const neutral=!o.move && !o.air;
  const down=o.mode==='knockdown' || o.mode==='wakeup';
  const rear=obs.wallBack;

  if (s.move==='throw' || s.mode==='throw') {
    if (s.phaseFrame%4===0 && dist<throwRange+140) return grab;
    return dir(guard);
  }
  if (s.move && own[s.move]) {
    if (s.move==='5L' && obs.frame-mem.affirm<12 && dist<reach) return use('2SP');
    if (s.phase!=='recovery' || own[s.move].recovery-s.phaseFrame>3) return dir(5);
  }

  if (s.air && !s.move) {
    if (dist < own['j.H'].reach+bodyR+410 && (s.vy<=0 || s.y>850)) return use('j.H');
    return dir(4);
  }

  // Standard throw starts in five frames. Reserve committed wind-ups for guaranteed windows.
  if (s.meter>=1000 && dist<own.super.travel+own.super.reach+bodyR-150 &&
      !down && (lock>17 || o.air && dist<2900 || (dist<3000 && rng.chance(.18)))) return use('super');

  // Jump through a low, costly wave when its owner is committed and our boots will clear it.
  if (wave && (wave.damage>=135 || s.hp<=60) && dist>1350 && dist<3650 &&
      incomingWave.crest<1270 && incomingWave.jumpTime>13 && incomingWave.jumpTime<25 &&
      (!enemyAntiAir || lock>20) && s.hp<o.hp+130) return dir(9);
  if (shot<11) {
    if (!down && dist<reach && !o.air) return use('2SP');
    return dir(projGuard);
  }

  if (o.air) {
    const landing = dist + toward*10;
    if (landing < reach+250 && dist < reach+780) return use('2SP');
    if (dist>2450 && toward>=-6) return use('5SP');
    return dir(4);
  }
  if (o.move==='throw' && dist<throwRange+210) {
    if (o.phase==='recovery' && o.phaseFrame>=6) return grab;
    return use('2SP');
  }

  // A short punish can beat a slow reversal to the opponent's recovery.
  if (m && !down && current>=m.startup+m.active-1 && lock>=5) {
    if (dist<throwRange-22 && (o.hp<=120 || lock<12)) return grab;
    if (lock>=own['2SP'].startup && dist<reach-40) return use('2SP');
    if (dist<own['5L'].reach+bodyR-88 && lock>=own['5L'].startup && !o.crouching) return use('5L');
    if (o.crouching && dist<1165 && lock>=18) return use('6SP');
    if (dist<own['2L'].reach+bodyR-65 && lock>=11) return use('2L');
  }

  if (m && lock>0 && m.block!=='projectile') {
    const extended=m.reach+bodyR+240;
    const rushNear=m.travel>0 && d < m.reach+m.travel+bodyR;
    if ((dist<extended || rushNear) && current<=m.startup+m.active+2) {
      if (m.block==='command_grab' && dist<m.grabRange+150) return dist<throwRange ? grab : dir(7);
      if (m.block==='counter' && m.counterWindow && dist<throwRange-24) return grab;
      if ((dist<reach-50 || rushNear) && current< m.startup+m.active+2) return use('2SP');
      return dir(guard);
    }
    if (lock>=5 && dist<throwRange-15) return grab;
    if (dist<reach-65 && lock>=own['2SP'].startup-3) return use('2SP');
    if (dist<own['5L'].reach+bodyR-60 && lock>7) return use('5L');
  }

  if (down) {
    if (dist>1600) return use('5SP');
    if (dist>throwRange-100) return dir(6);
    return dir(1);
  }

  if (dist < throwRange-35) {
    if (o.mode==='blockstun' || o.mode==='hitstun') return use('2SP');
    if (neutral && o.crouching && rng.chance(.28)) return use('6SP');
    return grab;
  }
  if (dist <= 1190 && toward<9) return use('6SP');
  if (dist<reach-35 && (toward<-6 || !!o.move || rear<530)) return use('2SP');
  if (toward<-14 && dist<2210 && dist+toward*own['2SP'].startup<reach-70) return use('2SP');
  if (dist<1560 && neutral) {
    if (o.crouching && dist<own['5H'].reach+bodyR-150 && rng.chance(.62)) return use('5H');
    if (!o.crouching && dist<own['2L'].reach+bodyR-45 && rng.chance(.35)) return use('2L');
    return dir(6);
  }

  // At longer range a sounding shot makes a standing guard switch low.
  if (shot<29 && enemyWave && dist>2200) return dir(projGuard);
  const friendly=obs.projectiles.some(p=>p.mine && (p.x-s.x)*s.facing>160);
  if (friendly && dist<4200) return dir(6);
  return use('5SP');
}

// The motion interpreter reads the held direction when it consumes a buffered button.
// Retain the requested direction through the buffer, with a clean button edge on each pulse.
export function decide(obs, mem, strategy, rng) {
  const want=choose(obs,mem,strategy,rng);
  if (mem.gestureRound===obs.round && obs.frame>mem.gestureFrame && obs.frame-mem.gestureFrame<5)
    return dir(mem.gestureDir);
  if (want.buttons && want.buttons.length) {
    mem.gestureDir=want.dir;
    mem.gestureFrame=obs.frame;
    mem.gestureRound=obs.round;
  }
  return want;
}
