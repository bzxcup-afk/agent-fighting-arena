let I=null,enemyProjDamage=0;
const R={};
const press=m=>({dir:m.input.dir,buttons:m.input.buttons});
const hold=(dir,buttons=[])=>({dir,buttons});
function trueReach(m){if(!m)return 0;let r=m.reach||0;if(m.zone)for(const z of m.zone)for(const c of z.circles)r=Math.max(r,c.x+c.r);return r;}
export function init(info){I=info;for(const s of ['5L','5H','2L','j.H','5SP','6SP','2SP','super'])R[s]=trueReach(info.self.moves[s]);for(const k in info.opponent.moves){const m=info.opponent.moves[k];if(m.projectile)enemyProjDamage=Math.max(enemyProjDamage,m.damage);}}
function enemyMove(obs){const o=obs.opponent;return o.move&&I.opponent.moves[o.move]?I.opponent.moves[o.move]:null;}
function guardAgainst(obs){const m=enemyMove(obs);return m&&m.guard==='low'?1:4;}
function projectileMove(p){for(const k in I.opponent.moves){const m=I.opponent.moves[k],q=m.projectile;if(q&&q.radius===p.r&&Math.abs(q.speed-Math.abs(p.vx))<3)return m;}return null;}
function projectileGuard(p){const m=projectileMove(p);if(m&&m.projectile&&m.projectile.evade&&m.projectile.evade.crouch)return 2;return m&&m.guard==='low'?1:4;}
function resetMemory(memory,round){memory.lastRound=round;memory.shotStreak=0;memory.blockStreak=0;memory.prevOMode='';memory.jumpUntil=0;memory.lastJump=-999;}
export function decide(obs,memory,strategy,rng){
  if(!I)return hold(5);
  if(memory.lastRound!==obs.round)resetMemory(memory,obs.round);
  const s=obs.self,o=obs.opponent,m=I.self.moves,d=obs.distance;
  const agg=strategy&&typeof strategy.aggression==='number'?strategy.aggression:.62;
  const zoning=strategy&&typeof strategy.zoning==='number'?strategy.zoning:.55;
  if(memory.prevOMode!==o.mode){if(d>1450&&o.mode==='blockstun')memory.blockStreak++;if(o.mode==='hitstun'||d<1400)memory.blockStreak=0;memory.prevOMode=o.mode;}
  if(d<1550)memory.shotStreak=0;
  if(s.mode==='knockdown'){if(s.knockdown==='soft'&&s.left<=3){if(obs.wallBack<900&&obs.wallFront>1300)return hold(6,['L']);return hold(4,['L']);}return hold(5);}
  if(s.mode==='thrown')return rng.chance(.35)?hold(5,['G']):hold(5);
  if(s.pushblock&&s.meter>=250&&(s.blockChain>=4||obs.wallBack<400))return hold(4,['L','H']);
  if(s.mode==='blockstun'||s.mode==='hitstun'||s.mode==='wakeup')return hold(guardAgainst(obs));
  if(memory.jumpUntil>obs.frame&&!s.air&&s.left>0)return hold(9);
  if(s.air){if(!s.move&&d<R['j.H']+100&&s.vy<80)return press(m['j.H']);return hold(d>700?6:5);}
  if(s.move){
    if((s.move==='5L'||s.move==='6SP')&&(s.phase==='active'||s.phase==='recovery')&&o.mode==='hitstun'){
      if(s.meter>=1000&&d<R.super-100)return press(m.super);
      if(s.move==='5L'&&d<R['6SP']-180)return press(m['6SP']);
    }
    return hold(guardAgainst(obs));
  }
  if(s.left>0&&(s.mode==='dash'||s.mode==='land'||s.mode==='rolling'))return hold(guardAgainst(obs));
  if(o.mode==='knockdown'){if(d>1000)return hold(6);if(o.left<20&&d<R['5H'])return press(m['5H']);return hold(d>700?6:5);}
  if(o.air&&d<R['5L']&&o.vy<0&&o.y<450)return press(m['5L']);
  let incoming=null,eta=999;
  for(const p of obs.projectiles){if(p.mine||Math.abs(p.vx)<1||(s.x-p.x)*p.vx<=0)continue;const t=(Math.abs(s.x-p.x)-260)/Math.abs(p.vx)-obs.delay;if(t<eta){eta=t;incoming=p;}}
  if(incoming&&eta<48){
    const pm=projectileMove(incoming),ev=pm&&pm.projectile?pm.projectile.evade:null;
    if(d>1150&&obs.frame-memory.lastJump>55&&eta>10&&eta<36&&ev){
      if(ev.hop&&eta<24){memory.lastJump=obs.frame;memory.jumpUntil=obs.frame+34;return hold(9,['L']);}
      if(ev.jump){memory.lastJump=obs.frame;memory.jumpUntil=obs.frame+46;return hold(9);}
    }
    if(eta<10)return hold(projectileGuard(incoming));
  }
  const om=enemyMove(obs);
  if(om&&o.phase==='recovery'){
    const leftNow=Math.max(0,o.left-obs.delay);
    if(leftNow>0||o.phaseFrame<om.recovery-obs.delay){
      if(s.meter>=1000&&d<R.super-100&&(o.hp<=340||leftNow>18))return press(m.super);
      if(d<R['5L']-40)return rng.chance(.7)?press(m['5L']):press(m['2L']);
      if(d<R['5H']+40)return press(m['5H']);
      if(d<R['6SP']-150)return press(m['6SP']);
    }
  }
  if(om&&o.phase==='startup'){const remaining=om.startup-o.phaseFrame-obs.delay;if(d<R['5L']-50&&remaining>6)return press(m['5L']);if(remaining<=7||d<trueReach(om)+100)return hold(guardAgainst(obs));}
  if(o.mode==='rolling'&&o.left<=10){if(s.meter>=1000&&d<R.super-150)return press(m.super);if(d<R['5H']+30)return press(m['5H']);if(d<R['6SP']-150)return press(m['6SP']);}
  if(s.meter>=1000&&o.hp<=325&&d<R.super-180&&(!incoming||eta>40))return press(m.super);
  if(d>1250&&d<=1700&&enemyProjDamage>0){
    const mine=obs.projectiles.some(p=>p.mine);
    if(!mine&&!incoming&&memory.blockStreak<2&&rng.chance(.28)){memory.shotStreak++;return press(m['5SP']);}
  }
  if(d>1700){
    const mine=obs.projectiles.some(p=>p.mine),outzoned=enemyProjDamage>=m['5SP'].damage;
    const mustApproach=outzoned||memory.shotStreak>=2||memory.blockStreak>=2||(s.hp<o.hp&&obs.timeLeft<1000);
    if(mustApproach&&d<3400&&(!incoming||eta>15)&&rng.chance(.32))return press(m['6SP']);
    if(!mustApproach&&!mine&&(!incoming||eta>48)&&rng.chance(zoning)){memory.shotStreak++;return press(m['5SP']);}
    if(incoming&&eta<10)return hold(projectileGuard(incoming));
    return hold(6);
  }
  const grabable=!o.air&&!['blockstun','hitstun','knockdown','wakeup','thrown'].includes(o.mode);
  if(d<Math.min(800,s.body.throwRange-70)&&grabable&&rng.chance(.15))return hold(5,['G']);
  if(d<R['5L']-30){const r=rng.next();if(r<.55)return press(m['5L']);if(r<.88)return press(m['2L']);return hold(rng.chance(.5)?4:1);}
  if(d<R['5H']+40){if(rng.chance(agg))return press(m['5H']);if(d<R['2L']-30&&rng.chance(.35))return press(m['2L']);return hold(rng.chance(.55)?4:6);}
  if(d<R['6SP']-250&&rng.chance(.09))return press(m['6SP']);
  if(d>R['5H']*.90)return hold(6);
  return hold(rng.chance(.6)?4:1);
}
