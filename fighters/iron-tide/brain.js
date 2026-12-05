let info;
let counterKit;
export function init(gameInfo) {
  info = gameInfo;
  counterKit = Object.values(info.opponent.moves).some(move => move?.block === "counter");
}

const go = { dir: 6 };
const guard = { dir: 4 };
const crouchGuard = { dir: 1 };
const throwInput = { dir: 5, buttons: ["G"] };
const neutral = { dir: 5 };
const jump = { dir: 9 };

function input(move) { return move.input; }

export function decide(obs, memory, strategy, rng) {
  const { self, opponent: foe, distance: d, delay, frame } = obs;
  const moves = info.self.moves;
  const jab = moves["5L"];
  const cross = moves["5H"];
  const low = moves["2L"];
  const airKick = moves["j.H"];
  const rush = moves["5SP"];
  const sweep = moves["6SP"];
  const rise = moves["2SP"];
  const superMove = moves.super;

  const previousMeter = memory.meter ?? self.meter;
  memory.meter = self.meter;
  const foeMove = foe.move && info.opponent.moves[foe.move];
  const foeLow = foeMove && foeMove.guard === "low";
  const defense = foeLow ? crouchGuard : guard;
  const height = self.y - (foe.air ? foe.y : 0);

  if (self.hp <= 0 || foe.hp <= 0) return neutral;

  if (self.move) {
    if (self.move === "5L" && self.phase !== "startup" && !foe.air && d < 1430
        && foe.hp > jab.damage && (self.meter - previousMeter >= jab.damage ||
            (!counterKit && foe.mode === "hitstun"))) return input(rush);
    return defense;
  }
  if (self.air) {
    const ahead = self.vx * self.facing;
    const projected = d - Math.max(0, ahead) * airKick.startup;
    if (self.vy <= 20 && height < 1230 && projected > -140 && projected < airKick.reach + 95) return input(airKick);
    return neutral;
  }
  if (self.mode === "hitstun" || self.mode === "blockstun" || self.mode === "knockdown"
      || self.mode === "wakeup" || self.mode === "thrown") return defense;

  for (const shot of obs.projectiles) {
    if (shot.mine) continue;
    const inbound = -(shot.vx * self.facing);
    const gap = (shot.x - self.x) * self.facing - inbound * delay;
    if (inbound > 0 && gap > -200 && gap < 700 + shot.r && shot.y < 1190) {
      return gap > 300 && d > 1400 ? jump : guard;
    }
  }

  const airborneThreat = foe.air && foe.y + foe.vy * delay > 130;
  if (airborneThreat) {
    const closing = -foe.vx * self.facing;
    const projected = d - Math.max(0, closing) * (rise.startup - 2);
    if (d < 1830 && projected < rise.reach + 310 && projected > -130 && foe.vy < 46) return input(rise);
    return d > 1600 ? go : guard;
  }

  if (foe.mode === "knockdown" || foe.mode === "wakeup" || foe.mode === "thrown") {
    return d > 710 ? go : guard;
  }

  const recovery = foe.phase === "recovery" && foeMove
    ? foeMove.recovery - foe.phaseFrame - delay : 0;
  if (recovery > 0) {
    if (self.meter >= superMove.meterCost && recovery >= superMove.startup - 2
        && d < superMove.reach + superMove.travel) return input(superMove);
    if (recovery >= cross.startup && d < cross.reach + 125 && !foe.crouching) return input(cross);
    if (recovery >= jab.startup - 2 && d < jab.reach + 130) return input(jab);
    if (recovery >= rush.startup - 2 && d < rush.reach + rush.travel) return input(rush);
  }

  const foeCommitted = foe.phase === "active" || foe.phase === "startup";
  if (foeCommitted && foeMove && d < foeMove.reach + foeMove.travel + 350) {
    if (foeMove.block === "counter" && d < self.body.throwRange - 45) return throwInput;
    return defense;
  }
  if (foe.move === "throw" && d < 780) return frame % 5 === 0 ? throwInput : defense;

  // Commit to a movement choice for several frames so delayed observations do not cause jitter.
  if (frame < (memory.until || 0)) return memory.held;
  let held;
  let count = 3;
  const blocking = foe.mode === "blockstun" || foe.mode === "block" ||
    (foe.vx * self.facing > 8 && d >= 620);
  if (counterKit && d <= self.body.throwRange - 65 && (blocking || rng.chance(.55))) {
    held = throwInput;
  } else if (counterKit && d > self.body.throwRange - 65 && d < 1550 && !blocking) {
    held = rng.chance(.68) ? go : guard;
    count = 7;
  } else if (counterKit && d >= 1550 && d < 2400 && !blocking && rng.chance(.34)) {
    held = jump;
    count = 5;
  } else if (self.meter >= superMove.meterCost && !blocking && d > 720 && d < 1800) {
    held = input(superMove);
  } else if (d <= Math.min(self.body.throwRange - 85, 800) && (blocking || rng.chance(.27))) {
    held = throwInput;
  } else if (d <= jab.reach + 125) {
    held = rng.chance(foe.crouching ? .62 : .25) ? input(low) : input(jab);
  } else if (d <= sweep.reach + 175 && blocking && !foe.crouching) {
    held = input(sweep);
  } else if (d <= cross.reach + 120 && rng.chance(.53)) {
    held = input(cross);
  } else if (d > 1180 && d < rush.reach + rush.travel - 40 && !counterKit && !blocking && rng.chance(.45)) {
    held = input(rush);
  } else if (d > 1850 && d < 3000 && foeMove && foeMove.block === "projectile") {
    held = jump;
  } else {
    held = go;
    count = d > 1220 ? 5 : 2;
  }
  memory.held = held;
  memory.until = frame + count;
  return held;
}
