// Vajra brain.js — delay-aware pressure with deliberate guard windows.
// Opponent/projectiles are delayed D frames; self is the current frame.
// Attacking every frame feeds punishes and gets blocked; so after each attack we
// HOLD GUARD for a real window, favor the high-damage fireball, throw to open
// turtles, and use the invuln super as a reversal.
let I, M;
export function init(info) { I = info; M = info.self.moves; }

const press = mv => ({ dir: mv.input.dir, buttons: mv.input.buttons });
const THROW = { dir: 5, buttons: ['G'] };
const FWD = { dir: 6, buttons: [] };
const HOLD = { dir: 4, buttons: [] };
const CROUCH = { dir: 1, buttons: [] };
const JUMPF = { dir: 9, buttons: [] };

function oguard(slot) {
  const mv = slot && I.opponent.moves[slot];
  return mv ? mv.guard : 'mid';
}
function enemyProj(obs) {
  const s = obs.self;
  let best = null;
  for (const p of obs.projectiles) {
    if (p.mine) continue;
    const rel = (p.x - s.x) * s.facing;
    if (rel > -150 && rel < 2400 && (!best || rel < best.rel)) best = { p, rel };
  }
  return best;
}

export function decide(obs, memory, strategy, rng) {
  const s = obs.self, o = obs.opponent, d = obs.distance, m = M;
  const jab = m['5L'], low = m['2L'], heavy = m['5H'], jh = m['j.H'];
  const proj = m['5SP'], rush = m['6SP'], aa = m['2SP'], sup = m['super'];
  const inc = enemyProj(obs);
  const oThreat = (o.phase === 'startup' || o.phase === 'active');
  const oRecover = (o.phase === 'recovery');
  const g = oguard(o.move);
  const blockNow = g === 'high' ? HOLD : CROUCH;
  const lead = s.hp - o.hp;
  const gap = lead > 180 ? 16 : (lead < -180 ? 5 : 10);

  function atk(mv, extra) {
    memory.guardUntil = obs.frame + (mv.total || 30) + (extra === undefined ? gap : extra);
    return press(mv);
  }
  function grab() {
    memory.guardUntil = obs.frame + 30 + gap;
    return THROW;
  }
  function guard() {
    return d > 1200 ? FWD : blockNow;
  }

  // (1) committed to my own attack: only act on cancel windows
  if (s.phase) {
    if ((s.phase === 'active' || s.phase === 'recovery') && s.combo > 0 && s.combo !== memory.cc) {
      const cur = m[s.move];
      if (cur && cur.cancel && cur.cancel.length) {
        memory.cc = s.combo;
        if (cur.cancel.includes('super') && s.meter >= 1000 && sup) {
          memory.guardUntil = obs.frame + (sup.total || 70) + 6;
          return press(sup);
        }
        if (cur.cancel.includes('special')) {
          const sp = (rush && rush.block === 'rush') ? rush : (proj || aa || rush);
          if (sp) {
            memory.guardUntil = obs.frame + (sp.total || 45) + 6;
            return press(sp);
          }
        }
      }
    }
    return HOLD;
  }
  if (s.combo === 0) memory.cc = -1;

  // (2) incoming enemy fireball: mostly crouch-block it, sometimes hop over
  if (inc && inc.rel < 1150 && !oThreat) return rng.chance(0.28) ? JUMPF : CROUCH;

  // (3) guard pacing: real defensive windows between attacks
  if (obs.frame < (memory.guardUntil || 0)) {
    if (oRecover && heavy && d <= heavy.reach) return atk(heavy);
    if (d <= 560 && !o.air && o.phase === null && rng.chance(0.12)) return grab();
    return guard();
  }

  // (4) airborne
  if (s.air) {
    if (jh && d < jh.reach + 350 && !o.air) return atk(jh, 4);
    return FWD;
  }

  // (5) anti-air (no 2SP in this kit; branch kept harmless)
  if (o.air && aa && aa.block === 'anti_air' && d < aa.reach + 450) return atk(aa);

  // (6) super (meter full): reversal when pressured, or a safe finisher
  if (sup && s.meter >= 1000) {
    const pressured = oThreat && d <= 1400;
    if (pressured || (s.hp < 300 && oThreat) || (d <= 850 && !oThreat) || (oRecover && d <= sup.reach)) {
      return atk(sup, 6);
    }
  }

  // (7) respect telegraphed attacks
  if (oThreat && d < 1600 && rng.chance(0.8)) return guard();

  // (8) whiff punish
  if (oRecover) {
    if (heavy && d <= heavy.reach) return atk(heavy);
    if (proj && d <= 1700) return atk(proj);
  }

  // (9) protect a life lead near time-out
  if (obs.timeLeft < 600 && lead > 0) {
    if (inc && inc.rel < 1600) return CROUCH;
    if (proj && d > 1000) return atk(proj, 22);
    return guard();
  }

  // (10) close / throw zone
  if (d <= 780) {
    const r = rng.next();
    const grabP = o.crouching ? 0.34 : 0.20;
    if (r < grabP && !o.air && o.phase === null) return grab();
    if (r < grabP + 0.20 && low) return atk(low);
    if (r < grabP + 0.42 && jab && d <= jab.reach) return atk(jab);
    if (r < grabP + 0.60 && heavy && d <= heavy.reach) return atk(heavy);
    if (r < grabP + 0.78 && rush && d > 480) return atk(rush);
    return guard();
  }

  // (11) mid range: high-damage fireball, occasional approach/poke
  if (d <= 1900) {
    const r = rng.next();
    if (r < 0.40 && proj) return atk(proj);
    if (r < 0.56 && rush && d > 1000) return atk(rush);
    if (r < 0.68 && heavy && d <= heavy.reach) return atk(heavy);
    if (r < 0.78 && low && d <= low.reach) return atk(low);
    return FWD;
  }

  // (12) long range: fireball to force approach, occasional dash-in
  const r = rng.next();
  if (r < 0.58 && proj) return atk(proj, 8);
  if (r < 0.70 && rush) return atk(rush, 6);
  return FWD;
}
