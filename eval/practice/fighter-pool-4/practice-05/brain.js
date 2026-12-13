let info;
export function init(i) { info=i; }
const act=(slot)=>info.self.moves[slot].input;
function choose(o,m,s,rng) {
 const me=o.self, en=o.opponent, d=o.distance, moves=info.self.moves;
 if (me.mode==='hitstun' || me.mode==='knockdown') return {dir:1,buttons:[]};
 if (me.move && me.phase!=='recovery') return {dir:5,buttons:[]};
 const incoming=o.projectiles.some(p=>!p.mine && Math.abs(p.x-me.x)<1100 && (p.x-me.x)*p.vx<0);
 if (incoming && d>1300) return {dir:1,buttons:[]};
 if (en.air && d<1500 && me.y<200) return act('2SP');
 if (me.meter>=1000 && !en.air && d<2350 && (en.move || d<1250)) return act('super');
 if (en.move && en.phase!=='recovery' && d<1400) {
   const e=info.opponent.moves[en.move];
   if(e && e.guard==='high') return {dir:4,buttons:[]};
   if(d<1000 && rng.chance(.18)) return act('2SP');
   return {dir:1,buttons:[]};
 }
 if (d<950) {
   if (en.mode==='blockstun' && rng.chance(.45)) return {dir:5,buttons:['G']};
   if (rng.chance(.75)) return act('2L');
   return act('5L');
 }
 if (d>1250 && d<1800 && en.phase==='recovery') return act('6SP');
 if (d<1050) return act('2L');
 if (d<2100 && rng.chance(.12)) return act('6SP');
 if (d>1500) return act('5SP');
 return {dir:6,buttons:[]};
}
export function decide(o,m,s,rng) {
 const x=choose(o,m,s,rng);
 if(x.buttons && x.buttons.length && o.frame%3!==0) return {dir:x.dir,buttons:[]};
 return x;
}
