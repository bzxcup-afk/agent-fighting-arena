// 玄汐 · 以对手的延迟快照外推交手窗口；所有指令走普通输入通道。
let own, enemy;
export function init(info) {
    own = info.self.moves;
    enemy = info.opponent.moves;
}

const FORWARD = { dir: 6 };
const DOWN_BACK = { dir: 1 };
const BACK = { dir: 4 };
const JUMP = { dir: 9 };
const THROW = { dir: 5, buttons: ["G"] };
const press = move => move.input;
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const side = (s, e) => e.x < s.x ? -1 : 1;

function elapsed(fighter, move) {
    if (fighter.phase === "startup") return fighter.phaseFrame;
    if (fighter.phase === "active") return move.startup + fighter.phaseFrame;
    if (fighter.phase === "recovery") return move.startup + move.active + fighter.phaseFrame;
    return 0;
}

function enemyState(o, history) {
    const s = o.self;
    const e = o.opponent;
    const m = enemy[e.move];
    const rawAge = m ? elapsed(e, m) : e.phaseFrame;
    const age = rawAge + o.delay;
    const locked = m && e.phase ? Math.max(0, m.total - age) : 0;
    const endActive = m ? m.startup + m.active - age : -1;
    const attackIn = m ? m.startup + 1 - age : Infinity;
    const dx = history.oldX === undefined ? 0 : e.x - history.oldX;
    const vx = clamp(Math.abs(dx) > 5 ? dx : e.vx, -120, 120);
    const rushLeft = m && m.travel && e.phase === "startup"
        ? m.travel * clamp((m.startup + 1 - rawAge) / 9, 0, 1)
        : 0;
    const reach = m ? m.reach + s.body.hurtW * .5 : 0;
    const half = e.body.hurtW * .5;
    const thrown = e.move === "throw" && age <= 10;
    const down = e.mode === "knockdown" || e.mode === "wakeup" || e.mode === "thrown";
    const stunned = e.mode === "hitstun" || e.mode === "blockstun";
    const air = e.air;
    const towards = side(s, e);
    const currentX = at(0);
    const d = Math.abs(currentX - s.x);

    function at(future) {
        const horizon = o.delay + future;
        let progress;
        if (rushLeft) {
            progress = rushLeft * clamp(horizon / Math.max(3, m.startup + 1 - rawAge), 0, 1) * e.facing;
        } else {
            const frames = air ? Math.min(horizon, 26)
                : locked ? Math.min(5, horizon)
                : Math.min(horizon, history.walkFrames > 4 ? 22 : 14);
            progress = vx * frames;
        }
        const target = clamp(e.x + progress, -5000 + half, 5000 - half);
        if (air) return target;
        return towards > 0
            ? Math.max(s.x + half + s.body.hurtW * .35, target)
            : Math.min(s.x - half - s.body.hurtW * .35, target);
    }

    function yAt(future) {
        if (!air) return 0;
        const frames = o.delay + future;
        return Math.max(0, e.y + e.vy * frames - 3.4 * frames * frames);
    }

    return { m, locked, endActive, attackIn, reach, half, thrown, down, stunned,
             air, e, towards, d, at, yAt, motion: vx * towards };
}

function crossing(o) {
    let arrival = Infinity;
    let friendly = false;
    for (const p of o.projectiles) {
        if (p.mine) {
            const now = p.x + p.vx * o.delay;
            const wall = p.vx > 0 ? 5200 : -5200;
            if ((wall - now) * p.vx > 0) friendly = true;
            continue;
        }
        if (!p.vx || p.y - p.r > o.self.body.hurtH || p.y + p.r < o.self.y) continue;
        const lane = p.x + p.vx * o.delay;
        const from = (o.self.x - lane) * Math.sign(p.vx);
        const width = o.self.body.hurtW * .5 + p.r;
        if (from < -width - Math.abs(p.vx) * 2) continue;
        arrival = Math.min(arrival, Math.max(0, (from - width) / Math.abs(p.vx)));
    }
    return { arrival, friendly };
}

function canHit(o, target, move, t, buffer = 24) {
    const expect = target.at(t);
    const d = (expect - o.self.x) * o.self.facing;
    if (d < -target.half * .25 || d > move.reach + target.half + move.travel - buffer) return false;
    if (!move.reachY) return true;
    const y = target.yAt(t);
    const height = target.e.crouching ? target.e.body.hurtH * .64 : target.e.body.hurtH;
    return y <= move.reachY[1] - 28 && y + height >= move.reachY[0] + 25;
}

export function decide(o, memory, strategy, rng) {
    const s = o.self;
    const e = o.opponent;
    if (memory.round !== o.round) {
        memory.round = o.round;
        memory.hp = s.hp;
        memory.meter = s.meter;
        memory.oldX = e.x;
        memory.walkFrames = 0;
        memory.guards = 0;
        memory.standFrames = 0;
        memory.shotSlot = null;
        memory.lastAttack = -30;
        memory.confirm = -100;
        memory.recentDamage = -100;
        memory.airAt = -100;
        memory.wasAir = false;
        memory.lastThrow = -100;
        memory.blockCount = 0;
        memory.oppWasBlocking = false;
    }
    const target = enemyState(o, memory);
    const { arrival, friendly } = crossing(o);
    if (e.move && enemy[e.move]?.projectile) memory.shotSlot = e.move;
    const shot = enemy[memory.shotSlot];
    const shotGuard = shot?.guard || "mid";
    const tookDamage = s.hp < memory.hp;
    if (tookDamage) memory.recentDamage = o.frame;
    if (!tookDamage && s.meter > memory.meter && s.move && s.phase !== "startup") {
        memory.confirm = o.frame;
    }
    if (s.air && !memory.wasAir) memory.airAt = o.frame;
    memory.wasAir = s.air;
    memory.hp = s.hp;
    memory.meter = s.meter;
    memory.walkFrames = Math.abs(e.x - memory.oldX) > 12 ? Math.min(40, memory.walkFrames + 1) : 0;
    memory.oldX = e.x;
    memory.guards = clamp(memory.guards * .982 + (e.crouching || e.mode === "blockstun" ? 1 : 0), 0, 45);
    memory.standFrames = clamp(memory.standFrames * .98 + (!e.move && !e.air && !e.crouching && Math.abs(e.vx) < 10 ? 1 : 0), 0, 48);

    const blocking = e.mode === "blockstun";
    if (blocking && !memory.oppWasBlocking) memory.blockCount += 1;
    memory.blockCount *= .998;
    memory.oppWasBlocking = blocking;

    const d = target.d;
    const move = target.m;
    const walkIn = target.motion < -18 && !target.locked;
    const rushThreat = move && move.travel && target.attackIn <= 15 && target.endActive >= -3;
    const melee = move && !move.projectile && move.block !== "teleport" &&
        target.endActive >= -4 && target.attackIn <= 30 &&
        d < Math.max(target.reach, move.grabRange || 0) + (rushThreat ? 420 : 130) &&
        (!move.reachY || s.y <= move.reachY[1] + 110);
    const threatAt = melee ? Math.max(0, target.attackIn) : Infinity;
    const nextImpact = Math.min(threatAt, arrival);
    const guard = arrival < threatAt + 2 && arrival < 22 ? shotGuard
        : melee ? move.guard
        : (target.air ? "high" : "mid");
    const hold = guard === "low" ? DOWN_BACK : BACK;
    const jab = own["5L"];
    const low = own["2L"];
    const heavy = own["5H"];
    const boot = own["j.H"];
    const pulse = own["5SP"];
    const slide = own["6SP"];
    const reversal = own["2SP"];
    const superMove = own.super;

    const confirmed = o.frame - memory.confirm < 9 && o.frame - memory.recentDamage > 6;
    if (s.move && s.phase) {
        const playing = own[s.move];
        if (playing && s.phase !== "startup" && confirmed) {
            if (s.meter >= 1000 && playing.cancel.includes("super") && superMove &&
                e.hp > 70 && d < 2800 && !target.air && !target.down) return press(superMove);
            if (playing.cancel.includes("special") && pulse && !friendly && d < 1060 &&
                e.hp > 67 && !target.air && !target.down && arrival > 14) return press(pulse);
        }
        return hold;
    }
    if (s.air) {
        if (boot && !target.down) {
            const flightAge = o.frame - memory.airAt;
            const expectAge = flightAge + boot.startup;
            const reach = boot.reach + target.half;
            const dSoon = Math.abs(target.at(boot.startup) - s.x - clamp(s.vx, -50, 50) * boot.startup);
            if (expectAge >= 28 && expectAge < 45 && dSoon < reach - 55 && s.y < 1620) return press(boot);
        }
        return BACK;
    }
    if (s.mode === "hitstun" || s.mode === "blockstun" || s.mode === "knockdown" ||
        s.mode === "wakeup" || s.mode === "thrown" || s.mode === "jump_start") return hold;

    if (target.down) {
        if (arrival <= 15) return hold;
        if (d > 1600 && d < 3900 && e.mode !== "wakeup") return FORWARD;
        return DOWN_BACK;
    }

    // A command grab is a movement cue; the normal throw also contests passive guards.
    const throwRange = s.body.throwRange || 900;
    const grabDanger = move?.block === "command_grab" && d < move.grabRange + 80 && target.attackIn <= 10 && target.endActive >= 0;
    if (grabDanger && nextImpact > 5 && o.frame - memory.lastThrow > 25) return JUMP;
    const throwWindow = !target.air && !target.stunned && d < throwRange - 36 && arrival > 16 &&
        Math.abs(target.at(6) - s.x) < throwRange - 10;
    if (throwWindow && o.frame - memory.lastThrow > 24 &&
        (target.thrown || (memory.guards > 14 && !target.locked && rng.chance(.18)) ||
         (melee && target.attackIn >= 6 && d < throwRange - 85))) {
        memory.lastThrow = o.frame;
        return THROW;
    }

    let best = null;
    let value = -Infinity;
    const offer = (m, v) => {
        if (v > value) {
            best = m;
            value = v;
        }
    };

    for (const m of [jab, low, heavy, slide, reversal, superMove]) {
        if (!m || (m.meterCost && s.meter < m.meterCost)) continue;
        const start = m.startup + 1;
        const horizon = m === reversal ? start + 2 : start;
        const inv = m.invuln?.frames || 0;
        const through = inv > 0 && nextImpact <= inv;
        if (!canHit(o, target, m, horizon, m.travel ? 75 : 42)) continue;
        const rush = m.block === "rush";
        if (m.guard === "low" && target.yAt(horizon) > 290) continue;
        if (target.air && m !== reversal && target.yAt(horizon) > 160 && m !== superMove) continue;
        if (nextImpact < start && !through) continue;
        if (arrival < start + 4 && !through && !rush) continue;
        if (move?.counterWindow && target.endActive >= 0 && horizon < target.attackIn + 3) continue;
        const punish = target.locked >= horizon + 3 && (horizon > target.endActive + 1 || horizon < target.attackIn - 1 || through);
        const airPunish = m === reversal && target.air && target.yAt(start - 2) > 0;
        const proactive = !target.locked || target.attackIn > start + 3;
        const lowMix = m.guard === "low" && !e.crouching ? Math.min(13, memory.standFrames * .57) : 0;
        let score = .19 * m.damage - .76 * start + lowMix;
        if (e.crouching && m.guard === "low" && !punish) score -= 14;
        if (m === jab) score += 9;
        if (m === low) score += 7;
        if (m === heavy) score += d > 1250 ? 5 : -10;
        if (m === reversal) score -= 18;
        if (m === slide) score += d > 1700 ? 1 : -20;
        if (m === superMove) score -= 35;
        if (punish) score += 27 + .09 * m.damage;
        if (through) score += 31;
        if (airPunish) score += 38;
        if (walkIn && !rush) score += 6;
        if (!proactive && !punish && !through && !airPunish) score -= 19;
        if (rush && target.motion > 20) score -= 17;
        if (m === slide) {
            if (target.yAt(horizon - 5) > 230 || e.crouching && !punish) continue;
            if (target.locked < horizon && d > 3250 && !walkIn) score -= 22;
            if (!punish && memory.blockCount > 1.4 && !e.crouching) score += 9;
            if (!punish && arrival <= start + 8) score -= 20;
        }
        if (rush && d < 1600 && !through && !punish) continue;
        if (m === superMove && target.down) continue;
        if (m === superMove && !punish && !through) {
            if (e.hp > m.damage || Math.abs(target.motion) < 24 || target.air) continue;
            score += 16;
        }
        if (m.knockdown === "hard" && (through || punish || airPunish)) score += 8;
        if (s.hp + 20 < e.hp && o.timeLeft < 540) score += 9;
        if (e.hp <= m.damage && (punish || through || walkIn)) score += 12;
        offer(m, score);
    }

    if (pulse && !friendly && !target.air) {
        const launch = pulse.startup + 1;
        const flight = Math.max(0, (d - 660) / pulse.projectile.speed);
        const clear = arrival > launch + 12;
        if (clear && !melee && d > 1520 && flight < pulse.projectile.lifetime - 2) {
            let score = 9 + Math.min(13, (d - 1500) * .006);
            if (d < 2310 && walkIn) score -= 18;
            if (d < 2180 && rushThreat) score -= 22;
            if (e.crouching || memory.guards > 15) score += 10;
            if (target.locked > launch + flight) score += 13;
            if (s.hp > e.hp + 60 && o.timeLeft < 830) score -= 11;
            if (d > 2600 && s.hp < e.hp && !e.crouching && target.locked < launch) {
                score -= Math.min(22, memory.blockCount * 11);
            }
            offer(pulse, score);
        }
    }

    if (nextImpact <= 8) {
        if (best && (best.invuln?.frames || 0) >= nextImpact && value > 20) return press(best);
        if (arrival <= 5 && !melee && d > 1400 && d < 3340 && shot && shot.projectile &&
            o.wallFront > 720 && o.timeLeft > 150 && rng.chance(.38)) return JUMP;
        return hold;
    }
    if (best && value >= (d > 1350 ? 7 : 4)) {
        memory.lastAttack = o.frame;
        return press(best);
    }
    if (arrival < 18 || (melee && target.attackIn < 18)) return hold;

    const ahead = s.hp - e.hp;
    if (ahead > 38 && o.timeLeft < 660) return d < 1750 && o.wallBack > 220 ? hold : DOWN_BACK;
    if (d < throwRange - 45 && !target.locked && !target.air && memory.guards > 23 &&
        o.frame - memory.lastThrow > 24 && rng.chance(.22)) {
        memory.lastThrow = o.frame;
        return THROW;
    }
    if (d <= 930 && o.frame - memory.lastAttack < 12) return hold;
    if (d < 1650 && target.air && target.yAt(7) > 600 && o.wallBack > 150) return BACK;
    if (d < 1000 && target.air) return hold;
    if (o.timeLeft < 300 && ahead < 0) return FORWARD;
    if (rushThreat) return hold;
    if (d > 900 || (!target.locked && memory.guards > 18)) return FORWARD;
    return hold;
}
