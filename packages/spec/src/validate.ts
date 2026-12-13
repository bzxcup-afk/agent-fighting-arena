import { bodyCost, bodyStats, isStandardShape, STANDARD_BODY } from './body';
import { ACTIVE_BALANCE, BALANCES, frameAdvantage, invulnRecoveryFloor, minFrames, moveCost, projectileBase, slotClass, type BalanceParams, type Limits } from './balance';
import { findInfiniteCombo } from './combo';
import { compileMoves } from './compile';
import { framesFileSchema, movesFileSchema } from './schema';
import { ALL_SLOTS, NORMAL_SLOTS, type Slot } from './slots';
import { NON_STRIKING, type BakedMove, type CompiledFighter, type FramesFile, type MoveDef, type MovesFile } from './types';

export interface ValidationError { path: string; actual: unknown; allowed: string; hint?: string }
export interface ValidationReport {
  bodyCost: number;
  ok: boolean;
  errors: ValidationError[];
  costs: Partial<Record<Slot, number>>;
  total: number;
  budget: number;
  minFrames: Partial<Record<Slot, { startup: number; recovery: number }>>;
  projectileBase: Partial<Record<Slot, { startup: number; recovery: number; buy: number }>>;
  balanceVersion: string;
}

const getAt = (o: unknown, path: (string | number)[]): unknown =>
  path.reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Record<string | number, unknown>)[k] : undefined), o);

function checkMove(s: Slot, m: MoveDef, b: BakedMove, bal: BalanceParams, errors: ValidationError[]) {
  const L: Limits = bal.limits;
  const p = (f: string) => `moves.json#moves.${s}.${f}`;
  const q = (f: string) => `frames.json#moves.${s}.${f}`;
  const add = (path: string, actual: unknown, allowed: string, hint?: string) => errors.push(hint ? { path, actual, allowed, hint } : { path, actual, allowed });
  const cls = slotClass(s);
  const total = b.startup + b.active + b.recovery;
  const striking = m.block !== 'projectile' && !NON_STRIKING.includes(m.block);

  if (cls === 'normal' && m.block !== 'strike') add(p('block'), m.block, '普通技只能使用 strike 积木');
  if (s === 'j.H' && m.guard !== 'high') add(p('guard'), m.guard, 'high（空中攻击一律为上段）');
  if (m.damage > L.maxDamage[cls]) add(p('damage'), m.damage, `≤ ${L.maxDamage[cls]}`);
  if (m.cancel?.includes('special') && cls !== 'normal') add(p('cancel'), m.cancel, '只有普通技可以取消成必杀');
  if (m.cancel?.includes('super') && cls === 'super') add(p('cancel'), m.cancel, '超必杀不能再取消');
  if (m.invuln) {
    if (m.block !== 'anti_air' && cls !== 'super') add(p('invuln'), m.invuln, '只有 anti_air 积木或超必杀可以带无敌');
    else {
      const max = cls === 'super' ? b.startup : b.startup + 2;
      if (m.invuln.frames > max) add(p('invuln.frames'), m.invuln.frames, `≤ ${max}`);
    }
    const V5 = L.specialInvuln;
    if (V5 && cls === 'special') {
      const cap = Math.max(0, Math.min(b.startup - V5.startupMinus, V5.max));
      if (m.invuln.frames > cap) add(p('invuln.frames'), m.invuln.frames, `≤ ${cap}（必杀技无敌帧 ≤ min(前摇 − ${V5.startupMinus}, ${V5.max})）`, '缩短无敌帧或加长前摇，让前摇末段可以被打中');
    }
    if (L.invulnMaxBlockAdv !== undefined) {
      const adv = frameAdvantage(m.blockstun, b);
      if (adv > L.invulnMaxBlockAdv) add(p('blockstun'), m.blockstun, `≤ ${m.blockstun - (adv - L.invulnMaxBlockAdv)}（带无敌的招式被防帧差 ≤ ${L.invulnMaxBlockAdv}）`);
    }
  }
  if (striking && m.attackParts.length === 0) add(p('attackParts'), m.attackParts, '至少 1 个攻击部位');

  if (b.active > L.maxActive) add(q('active'), b.active, `≤ ${L.maxActive}`);
  if (b.hit.length !== b.active) add(q('hit'), b.hit.length, `长度 = active（${b.active}）`);
  if (b.parts && (b.parts.length !== b.hit.length
    || b.parts.some((ps, k) => ps.length !== b.hit[k]!.length || ps.some(i => i >= m.attackParts.length)))) {
    add(q('parts'), '与 hit 不一致', 'parts 必须与 hit 同形，且每个值都是 attackParts 的下标');
  }
  if (b.hurtExt.length !== total) add(q('hurtExt'), b.hurtExt.length, `长度 = 总帧数（${total}）`);
  if (b.lEff > L.maxLEff) add(q('lEff'), b.lEff, `≤ ${L.maxLEff}`, '缩短武器或攻击部位');
  const reach = Math.max(0, ...b.hit.flat().map(c => Math.abs(c.x) + c.r)); // 向前、向后的攻击距离都算
  if (b.lEff < reach) add(q('lEff'), b.lEff, `≥ ${reach}（攻击圆的实际最远距离）`, 'lEff 必须由烘焙器根据攻击圆计算');
  if (striking) {
    const covered = b.hit.every((cs, k) => cs.every(c =>
      (b.hurtExt[b.startup + k] ?? []).some(e => e.x === c.x && e.y === c.y && e.r >= Math.floor((c.r * 6) / 5))));
    const window = b.hurtExt.slice(Math.max(0, b.startup - 4)).every(cs => cs.length > 0);
    if (!covered || !window) add(q('hurtExt'), '缺失或不足', '前摇最后 4 帧到收招结束都要有受击延伸；生效帧的延伸圆须覆盖攻击圆的 1.2 倍');
  }
  if (m.block === 'anti_air' && m.cancel?.length) add(p('cancel'), m.cancel, '对空技不能取消');
  if (m.block === 'anti_air' && L.antiAirMaxRise !== undefined && m.antiAir.rise > L.antiAirMaxRise) {
    add(p('antiAir.rise'), m.antiAir.rise, `≤ ${L.antiAirMaxRise}`, '降低上升高度；覆盖越高越贵');
  }

  const mf = minFrames(s, m, b.lEff, bal);
  if (b.startup < mf.startup) add(q('startup'), b.startup, `≥ ${mf.startup}`, `按伤害 ${m.damage} 和 L_eff ${(b.lEff / 1000).toFixed(2)} m 计算；可以延长动作前摇，也可以缩短攻击部位或降低伤害`);
  if (b.recovery < mf.recovery) add(q('recovery'), b.recovery, `≥ ${mf.recovery}`, '延长动作的收招段');

  if (m.block === 'projectile') {
    if (b.startup < L.projectile.minStartup) add(q('startup'), b.startup, `≥ ${L.projectile.minStartup}（飞行道具）`);
    if (b.recovery < L.projectile.minRecovery) add(q('recovery'), b.recovery, `≥ ${L.projectile.minRecovery}（飞行道具）`);
    if (L.projectileMaxSpeed !== undefined && m.projectile.speed > L.projectileMaxSpeed) {
      add(p('projectile.speed'), m.projectile.speed, `≤ ${L.projectileMaxSpeed}`, '降低弹速；要保持射程可以加长 lifetime');
    }
    if (!b.spawn) add(q('spawn'), undefined, '飞行道具招式需要 spawn 标记', '在 Blender 动作中添加 spawn 时间轴标记');
    else {
      const a0 = b.startup + 1;
      const a1 = b.startup + b.active;
      if (b.spawn.frame < a0 || b.spawn.frame > a1) add(q('spawn.frame'), b.spawn.frame, `${a0}..${a1}（必须落在生效段内）`);
      const projReach = Math.abs(b.spawn.x) + m.projectile.radius;
      if (b.lEff < projReach) add(q('lEff'), b.lEff, `≥ ${projReach}（生成点 x + 弹体半径）`, 'lEff 必须由烘焙器根据生成点计算');
      if (projReach > L.maxLEff) add(q('spawn.x'), b.spawn.x, `生成点 x + 弹体半径 ≤ ${L.maxLEff}`);
      if (L.projectileMaxBottom !== undefined && b.spawn.y - m.projectile.radius > L.projectileMaxBottom) {
        add(q('spawn.y'), b.spawn.y, `生成点 y − 弹体半径 ≤ ${L.projectileMaxBottom}（要能打到站立的对手）`, '把出手点放低');
      }
    }
  }
  if (m.block === 'anti_air' && m.invuln && b.recovery < L.invulnRecovery) add(q('recovery'), b.recovery, `≥ ${L.invulnRecovery}（带无敌的对空技）`);
  const rf = invulnRecoveryFloor(s, m, b.lEff, bal);
  if (rf !== null && b.recovery < rf) add(q('recovery'), b.recovery, `≥ ${rf}（带全身无敌的必杀技）`, '延长收招，打空或被防后要有破绽');
  if (m.block === 'rush') {
    const r = m.rush;
    if (r.fromFrame > r.toFrame || r.toFrame > b.startup + b.active) add(p('rush'), r, `1 ≤ fromFrame ≤ toFrame ≤ ${b.startup + b.active}`);
    else if (Math.ceil(r.distance / (r.toFrame - r.fromFrame + 1)) > L.maxRushPerFrame) {
      add(p('rush'), r, `每帧位移 ≤ ${L.maxRushPerFrame} u`, '拉长 fromFrame..toFrame 区间，防止一帧内穿过对手');
    }
  }
  if (m.block === 'counter') {
    const c = m.counter;
    if (c.from > c.to || c.to > b.startup) add(p('counter'), c, `1 ≤ from ≤ to ≤ 前摇（${b.startup}）`, '当身窗口必须落在前摇内');
    else if (c.to - c.from + 1 > L.counter.maxWindow) add(p('counter'), c, `窗口 ≤ ${L.counter.maxWindow} 帧`);
    if (b.recovery < L.counter.minRecovery) add(q('recovery'), b.recovery, `≥ ${L.counter.minRecovery}（当身落空的收招）`);
  }
  if (m.block === 'command_grab') {
    if (b.startup < L.commandGrab.minStartup) add(q('startup'), b.startup, `≥ ${L.commandGrab.minStartup}（指令投）`);
    if (b.recovery < L.commandGrab.minRecovery) add(q('recovery'), b.recovery, `≥ ${L.commandGrab.minRecovery}（指令投落空的收招）`);
    if (b.lEff < m.grab.range) add(q('lEff'), b.lEff, `≥ ${m.grab.range}（投技距离）`, 'lEff 必须由烘焙器按投技距离给出');
  }
  if (m.block === 'teleport') {
    const t = m.teleport;
    const min = t.anchor === 'opponent' ? L.teleport.minOpponentOffset : L.teleport.minSelfOffset;
    if (Math.abs(t.offset) < min) add(p('teleport.offset'), t.offset, `|offset| ≥ ${min}`);
    if (b.recovery < L.teleport.minRecovery) add(q('recovery'), b.recovery, `≥ ${L.teleport.minRecovery}（瞬移出现后的硬直）`);
  }
  if ((striking || m.block === 'projectile') && b.startup >= L.windupFrames && b.windup.angleDeg < L.windupAngle && b.windup.travel < L.windupTravel) {
    add(q('windup'), b.windup, `前摇 ≥ ${L.windupFrames} 帧时需要蓄力：转角 ≥ ${L.windupAngle}° 或末端位移 ≥ ${L.windupTravel} u`);
  }
}

export function validateFighter(movesRaw: unknown, framesRaw: unknown, bal: BalanceParams = ACTIVE_BALANCE): ValidationReport {
  const errors: ValidationError[] = [];
  const costs: Partial<Record<Slot, number>> = {};
  const mins: Partial<Record<Slot, { startup: number; recovery: number }>> = {};
  const bases: ValidationReport['projectileBase'] = {};
  let total = 0;
  let bodyCostV = 0;
  const report = (): ValidationReport => ({ ok: errors.length === 0, errors, costs, total, bodyCost: bodyCostV, budget: bal.limits.budget, minFrames: mins, projectileBase: bases, balanceVersion: bal.version });

  const mp = movesFileSchema.safeParse(movesRaw);
  const fp = framesFileSchema.safeParse(framesRaw);
  if (!mp.success) for (const i of mp.error.issues) errors.push({ path: `moves.json#${i.path.join('.')}`, actual: getAt(movesRaw, i.path), allowed: i.message });
  if (!fp.success) for (const i of fp.error.issues) errors.push({ path: `frames.json#${i.path.join('.')}`, actual: getAt(framesRaw, i.path), allowed: i.message });
  if (!mp.success || !fp.success) return report();

  const moves = mp.data.moves as Partial<Record<Slot, MoveDef>>;
  const frames = fp.data.moves as Partial<Record<Slot, BakedMove>>;
  for (const s of NORMAL_SLOTS) if (!moves[s]) errors.push({ path: `moves.json#moves.${s}`, actual: undefined, allowed: '必填的普通技槽位' });

  for (const s of ALL_SLOTS) {
    const m = moves[s];
    const b = frames[s];
    if (!m && !b) continue;
    if (m && !b) { errors.push({ path: `frames.json#moves.${s}`, actual: undefined, allowed: '每个招式都需要烘焙数据', hint: `在 Blender 中创建动作 move_${s}` }); continue; }
    if (!m && b) { errors.push({ path: `moves.json#moves.${s}`, actual: undefined, allowed: '这份烘焙数据没有对应的招式定义' }); continue; }
    checkMove(s, m!, b!, bal, errors);
    mins[s] = minFrames(s, m!, b!.lEff, bal);
    const pb = projectileBase(s, m!, b!, bal);
    if (pb) {
      const C = bal.cost;
      const buy = Math.floor((Math.max(0, pb.startup - b!.startup) * C.projBuyW) / 1000) + Math.floor((Math.max(0, pb.recovery - b!.recovery) * (C.projBuyRW || C.projBuyW)) / 1000);
      bases[s] = { ...pb, buy };
    }
    costs[s] = moveCost(s, m!, b!, bal);
    total += costs[s]!;
  }
  const body = fp.data.body ?? STANDARD_BODY;
  if (!isStandardShape(body)) {
    if (!bal.cost.body) errors.push({ path: 'frames.json#body', actual: body, allowed: `平衡版本 ${bal.version} 不支持改体型（height / arm / leg 都必须是 1）` });
    else { bodyCostV = bodyCost(body, bal.cost.body); total += bodyCostV; }
  }
  if (total > bal.limits.budget) errors.push({ path: 'budget', actual: total, allowed: `≤ ${bal.limits.budget}`, hint: bodyCostV > 0 ? `其中体型 ${bodyCostV} 点：降低伤害或臂展、留空某个必杀槽位，或缩小体型偏离`
    : bodyCostV < 0 ? `体型返还 ${-bodyCostV} 点已计入，仍然超出：降低伤害或臂展，或者留空某个必杀槽位`
      : '降低伤害或臂展，或者留空某个必杀槽位' });
  if (errors.length === 0) {
    const cyc = findInfiniteCombo(compileMoves(moves, frames));
    if (cyc) errors.push({ path: 'combo', actual: cyc.join(' → '), allowed: '不允许存在无限连' });
  }
  return report();
}

export function compileFighter(id: string, movesRaw: unknown, framesRaw: unknown, bal: BalanceParams = ACTIVE_BALANCE): CompiledFighter {
  const r = validateFighter(movesRaw, framesRaw, bal);
  if (!r.ok) {
    throw new Error(`角色 ${id} 校验失败：\n` + r.errors.map(e => `${e.path}: ${JSON.stringify(e.actual)}（允许：${e.allowed}）`).join('\n'));
  }
  // 用解析后的数据编译：非打击积木省略的打击字段由 Schema 默认值补齐
  const mv = movesFileSchema.parse(movesRaw) as MovesFile;
  const fr = framesFileSchema.parse(framesRaw) as FramesFile;
  const body = fr.body ?? STANDARD_BODY;
  return { id, moves: compileMoves(mv.moves, fr.moves), body, stats: bodyStats(body), balance: bal.version };
}

/**
 * 网页对战 / 回放用：旧赛季作品可能在当前平衡版本下超预算或不达标，但并非违规。
 * 依次按来源版本（已知时）、当前版本、更早的平衡版本校验，仍不过就放开预算上限；其他错误照常报（抛第一个错误）。
 *
 * 结果的 `balance` 只记来源版本 `known`：能通过哪个版本不等于是按哪个版本做的（旧作品成本低时也能通过 bal-4），
 * 来源不明时留空，rules-0.7 下按 bal-4 之前的角色补飞行道具帧（`fighterForRules`）。
 */
export function compileLegacyFighter(id: string, movesRaw: unknown, framesRaw: unknown, known?: string): CompiledFighter {
  const own = known ? BALANCES[known] : undefined;
  const older = Object.values(BALANCES).filter(b => b !== ACTIVE_BALANCE && b !== own).reverse();
  const relaxed: BalanceParams = { ...ACTIVE_BALANCE, limits: { ...ACTIVE_BALANCE.limits, budget: Number.POSITIVE_INFINITY } };
  const order = [...(own ? [own] : []), ...(own === ACTIVE_BALANCE ? [] : [ACTIVE_BALANCE]), ...older, relaxed];
  let first: unknown;
  for (const bal of order) {
    try {
      const { balance: _passed, ...f } = compileFighter(id, movesRaw, framesRaw, bal);
      return known ? { ...f, balance: known } : f;
    } catch (e) { first ??= e; }
  }
  throw first;
}
