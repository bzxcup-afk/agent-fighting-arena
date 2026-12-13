// 铁经 · 战术脑：延迟补偿 + 反当身/反瞬移 + 挥空反击 + 距离分层 + 投择 + 取消连段 + 跳弹。
let I, MY, OP, MS, OS, DEF, DELAY;

function zstat(m) {
  let maxX = -1e9;
  const z = m.zone || [];
  for (let i = 0; i < z.length; i++) {
    const cs = z[i].circles || [];
    for (let j = 0; j < cs.length; j++) if (cs[j].x + cs[j].r > maxX) maxX = cs[j].x + cs[j].r;
  }
  if (maxX < -1e8) maxX = m.reach || 0;
  return { maxX: maxX };
}

function table(moves) {
  const out = {};
  for (const k in moves) {
    const m = moves[k];
    out[k] = { m: m, s: zstat(m), su: m.startup, ac: m.active, re: m.recovery,
               dmg: m.damage, guard: m.guard, kd: m.knockdown, block: m.block,
               cancel: m.cancel || [], inv: m.invuln, proj: m.projectile,
               cw: m.counterWindow, tp: m.teleport };
  }
  return out;
}

export function init(info) {
  I = info;
  DELAY = info.delay || 10;
  DEF = info.defense;
  MY = table(info.self.moves);
  OP = table(info.opponent.moves);
  MS = {}; OS = {};
  let oppReach = 0, oppProj = null, hasCounter = false;
  for (const k in MY) MS[k] = MY[k].s;
  for (const k in OP) {
    OS[k] = OP[k].s;
    const e = OP[k], r = e.s.maxX + 320;
    if (r > oppReach) oppReach = r;
    if (e.proj && (!oppProj || e.proj.speed > oppProj.proj.speed)) oppProj = e;
    if (e.block === 'counter') hasCounter = true;
  }
  I.oppReach = oppReach;
  I.oppProj = oppProj;
  I.hasCounter = hasCounter;
  I.projGuard = oppProj ? oppProj.m.guard : 'mid';
  I.projEvade = oppProj && oppProj.proj ? oppProj.proj.evade : null;
}

function press(m) { return { dir: m.input.dir, buttons: m.input.buttons.slice() }; }
function hold(dir) { return { dir: dir, buttons: [] }; }
function p(entry) { return press(entry.m); }
function R(e) { return e ? e.s.maxX + 280 : 0; }
function dur(e) { return e.su + e.ac + e.re; }

function phaseAt(o, e, D) {
  if (!o || !o.phase) return { phase: 'idle', pf: 0, e: null };
  let ph = o.phase, f = (o.phaseFrame || 0) + D;
  if (!e) return { phase: ph, pf: f, e: e };
  if (ph === 'startup' && f > e.su) { f -= e.su; ph = 'active'; }
  if (ph === 'active' && f > e.ac) { f -= e.ac; ph = 'recovery'; }
  if (ph === 'recovery' && f > e.re) { f -= e.re; ph = 'idle'; }
  return { phase: ph, pf: f, e: e };
}

function pick(opts, d, rng, bonus, maxDur, minRem) {
  let best = null, score = -1e9;
  for (let i = 0; i < opts.length; i++) {
    const e = opts[i];
    if (!e || d > R(e)) continue;
    if (maxDur && dur(e) > maxDur) continue;
    if (minRem && e.su > minRem + 3) continue;
    let v = e.dmg - (e.su + e.re) * 0.4;
    if (e.kd === 'soft' || e.kd === 'hard' || e.kd === 'launch') v += 24;
    if (e.inv) v += 8;
    if (e.block === 'projectile') v -= 20;
    if (bonus) v += bonus(e);
    if (rng) v += rng.next() * 8;
    if (v > score) { score = v; best = e; }
  }
  return best;
}

function guardDir(o, e) {
  if (o.air) return 4;
  if (e && e.guard === 'high') return 4;
  if (e && e.guard === 'low') return 1;
  if (e && e.guard === 'mid') return 1;
  return I.projGuard === 'high' ? 4 : 1;
}

function projBlockDir(o, ev) {
  if (ev && ev.crouch) return 1;
  if (I.projGuard === 'high') return 4;
  return o.air ? 4 : 1;
}

function antiCounter(obs, memory, rng, s, o, d, D, ph, oe, gd, tt, maxDur, mineProj, ev) {
  const n5L = MY['5L'], n5H = MY['5H'], n2L = MY['2L'], p5 = MY['5SP'], p6 = MY['6SP'], p2 = MY['2SP'], sup = MY['super'];
  if (s.air) return hold(d < 700 ? 4 : 6);
  if (s.knockdown) {
    const buf = DEF ? DEF.buffer : 5;
    if (s.knockdown === 'soft' && s.left <= buf + 1) return { dir: 4, buttons: ['L'] };
    return hold(1);
  }
  if (s.left > 0) return hold(gd);
  if (s.phase) {
    const cur = MY[s.move];
    if (cur && (s.phase === 'active' || s.phase === 'recovery') && s.combo >= 1 && o.left > 2) {
      if (cur.cancel.indexOf('super') >= 0 && sup && s.meter >= 1000) return p(sup);
      if (cur.cancel.indexOf('special') >= 0) {
        const e = pick([p6, p2, p5], d, null, null, 0, 0);
        if (e && e.su <= 20) return p(e);
      }
    }
    return hold(5);
  }
  if (tt < 12) return hold(projBlockDir(o, ev));
  if (o.air && o.y > 200) {
    if (p2 && d < R(p2) + 450) return p(p2);
    return hold(4);
  }
  let rem = 0, vulnerable = false;
  if (oe && ph.phase === 'recovery') { rem = oe.re - ph.pf; vulnerable = true; }
  else if (oe && ph.phase === 'active' && (oe.block === 'counter' || oe.block === 'teleport')) {
    rem = oe.ac - ph.pf + oe.re; vulnerable = true;
  } else if (o.left > 0 && !o.phase) { rem = o.left - D; vulnerable = rem > 0; }
  if (vulnerable && rem >= 0) {
    if (sup && s.meter >= 1000 && d < R(sup) && sup.su <= rem + 6) return p(sup);
    const rushOK = d > 1400 && d < R(p6) - 100;
    const opts = rushOK ? [p6, n5H, n5L, n2L] : [n5H, n5L, n2L];
    const e = pick(opts, d, rng, function (x) { return x.su <= rem + 3 ? 35 : -80; }, 0, rem);
    if (e) return p(e);
    return hold(gd);
  }
  if (oe && ph.phase === 'startup' && (oe.block === 'counter' || oe.block === 'teleport')) {
    if (d < 780 && tt >= 18 && rng.chance(0.4)) return { dir: 5, buttons: ['G'] };
    return hold(gd);
  }
  if (oe && (ph.phase === 'startup' || ph.phase === 'active') && d <= OS[o.move].maxX + 320) return hold(gd);
  if (d > 1650) {
    if (p5 && !mineProj && !maxDur && d < 4600 && rng.chance(0.75)) return p(p5);
    return hold(rng.chance(0.25) ? gd : 6);
  }
  if (d < 760 && !o.phase && o.left === 0 && tt >= 20 && rng.chance(0.22)) return { dir: 5, buttons: ['G'] };
  if (d < 1100 && rng.chance(0.12)) return hold(6);
  return hold(gd);
}

export function decide(obs, memory, strategy, rng) {
  const s = obs.self, o = obs.opponent, d = obs.distance, D = obs.delay || DELAY;
  const n5L = MY['5L'], n5H = MY['5H'], n2L = MY['2L'], nJH = MY['j.H'];
  const p5 = MY['5SP'], p6 = MY['6SP'], p2 = MY['2SP'], sup = MY['super'];

  if (!memory.ready) { memory.ready = 1; memory.airUsed = 0; memory.close = 0; }
  if (d < 1000) memory.close++; else memory.close = 0;

  const oe = o.move ? OP[o.move] : null;
  const ph = phaseAt(o, oe, D);
  const gd = guardDir(o, oe);
  let incoming = null, mineProj = false;
  for (let i = 0; i < obs.projectiles.length; i++) {
    const q = obs.projectiles[i];
    if (q.mine) { mineProj = true; continue; }
    if (q.vx === 0) continue;
    const cx = q.x + q.vx * D;
    const tt = (s.x - cx) / q.vx;
    if (tt >= -2 && tt < 60 && (!incoming || tt < incoming.t)) incoming = { q: q, t: tt };
  }
  const ev = I.projEvade;
  const tt = incoming ? incoming.t : 999;
  const maxDur = tt < 60 ? tt - 2 : 0;

  if (I.hasCounter) return antiCounter(obs, memory, rng, s, o, d, D, ph, oe, gd, tt, maxDur, mineProj, ev);

  if (s.air) {
    if (nJH && !memory.airUsed && d < R(nJH) + 150 && s.y > 150 && rng.chance(0.85)) {
      memory.airUsed = 1; return p(nJH);
    }
    return hold(d < 700 ? 4 : 6);
  }
  memory.airUsed = 0;

  if (s.knockdown) {
    const buf = DEF ? DEF.buffer : 5;
    if (s.knockdown === 'soft' && s.left <= buf + 1) return { dir: 4, buttons: ['L'] };
    return hold(1);
  }
  if (s.rollDir !== 0) return hold(s.rollDir > 0 ? 6 : 4);

  if (s.phase) {
    const cur = MY[s.move];
    if (cur && (s.phase === 'active' || s.phase === 'recovery') && s.combo >= 1 && o.left > 2) {
      if (cur.cancel.indexOf('super') >= 0 && sup && s.meter >= 1000) return p(sup);
      if (cur.cancel.indexOf('special') >= 0) {
        const e = pick([p6, p2, p5], d, null, null, 0, 0);
        if (e && e.su <= 20) return p(e);
      }
    }
    return hold(5);
  }

  if (s.left > 0) {
    if (s.pushblock && d < 1500 && (ph.phase === 'startup' || ph.phase === 'active') &&
        (s.hp < 450 || memory.close > 30 || rng.chance(0.3))) return { dir: 4, buttons: ['L', 'H'] };
    return hold(gd);
  }

  // 大跳能越过弹体时，算好到达时间跳过它并顺势压近距离，避免被削血与收招锁死。
  if (ev && ev.jump && tt >= 11 && tt <= 27 && d > 900 && rng.chance(0.7)) return { dir: 9, buttons: [] };
  if (tt < 12) return hold(projBlockDir(o, ev));
  if (tt < 24 && !o.phase && rng.chance(0.5)) return hold(projBlockDir(o, ev));

  if (o.air && o.y > 200) {
    if (p2 && d < R(p2) + 450 && rng.chance(0.8)) return p(p2);
    if (n5H && d < R(n5H) + 200 && rng.chance(0.4)) return p(n5H);
    return hold(4);
  }

  const isProjMove = oe && oe.block === 'projectile';
  if (o.knockdown) {
    const rem = o.left - D;
    if (d > 1200) return hold(6);
    if (rem <= (n5H ? n5H.su : 19) + 5 && rem >= -2 && n5H && d < R(n5H) && !maxDur) return p(n5H);
    if (rem <= 5) return hold(1);
    return hold(d > 700 ? 6 : 5);
  }
  if (isProjMove && ph.phase === 'startup') {
    const spawnIn = oe.su - ph.pf;
    if (p6 && d > 1400 && d < R(p6) - 100 && spawnIn >= p6.su - 4 && !maxDur) return p(p6);
    if (d < 1100 && spawnIn > 8) return hold(6);
    if (spawnIn < 16) return hold(projBlockDir(o, ev));
  }

  let rem = 0, vulnerable = false;
  if (oe && ph.phase === 'recovery') { rem = oe.re - ph.pf; vulnerable = true; }
  else if (oe && ph.phase === 'active' && (oe.block === 'counter' || oe.block === 'teleport')) { rem = oe.ac - ph.pf + oe.re; vulnerable = true; }
  else if (o.left > 0 && !o.phase) { rem = o.left - D; vulnerable = rem > 0; }
  if (vulnerable && rem >= 0) {
    if (sup && s.meter >= 1000 && d < R(sup) && sup.su <= rem + 6 && !maxDur) return p(sup);
    const rushOK = d > 1400 && d < R(p6) - 100;
    const opts = rushOK ? [p6, n5H, n5L, n2L, p5] : [n5H, n5L, n2L, p5];
    const e = pick(opts, d, rng, function (x) { return x.su <= rem + 3 ? 35 : -80; }, maxDur, rem);
    if (e) return p(e);
    if (d < 800 && tt >= 18 && rng.chance(0.3)) return { dir: 5, buttons: ['G'] };
    return hold(gd);
  }

  const oppReach = oe ? OS[o.move].maxX + 320 : 0;
  const threatened = !!oe && (ph.phase === 'startup' || ph.phase === 'active') && d <= oppReach;
  if (threatened) {
    if (sup && s.meter >= 1000 && d < R(sup) && (s.hp < 350 || rng.chance(0.25))) return p(sup);
    return hold(gd);
  }
  if (sup && s.meter >= 1000 && d < R(sup) - 100 && !maxDur && rng.chance(0.3)) return p(sup);

  const behind = s.hp < o.hp - 150;
  const late = obs.timeLeft < 480;
  const passive = late && s.hp > o.hp;
  const rushR = R(p6), hR = R(n5H);

  if (d > rushR) {
    if (p5 && !mineProj && !maxDur && d < 4600 && rng.chance(behind ? 0.5 : 0.62)) return p(p5);
    if (rng.chance(0.05) && nJH && d < 2600 && !maxDur) return { dir: 9, buttons: ['L'] };
    return hold(6);
  }
  if (d > hR) {
    if (p5 && !mineProj && !maxDur && rng.chance(0.28)) return p(p5);
    if (d < (I.oppReach || 0) + 200 && rng.chance(0.35)) return hold(gd);
    return hold(passive ? 4 : 6);
  }
  if (d > R(n5L) + 60) {
    if (n5H && d < hR && !maxDur && rng.chance(passive ? 0.3 : 0.65)) return p(n5H);
    if (p5 && !mineProj && !maxDur && rng.chance(0.07)) return p(p5);
    if (d < (I.oppReach || 0) + 250 && rng.chance(0.3)) return hold(gd);
    return hold(passive ? 4 : 6);
  }

  const canThrow = d < 800 && !o.phase && o.left === 0 && !o.air && tt >= 20;
  if (canThrow && memory.close > 20 && rng.chance(passive ? 0.1 : 0.24)) return { dir: 5, buttons: ['G'] };
  if (rng.chance(passive ? 0.35 : 0.16)) return hold(gd);
  const e = pick([n5L, n2L, n5H], d, rng, null, maxDur, 0);
  if (e) return p(e);
  return hold(6);
}
