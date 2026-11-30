// packages/spec/src/body.ts
import { z } from 'zod';

/** 体型（千分整数）。wings / tail：是否带整组翅膀、尾巴骨骼 */
export interface Body { height: number; arm: number; leg: number; wings: boolean; tail: boolean }
export interface BodyStats {
  hurt: { stand: { w: number; h: number }; crouch: { w: number; h: number }; air: { w: number; h: number } };
  pushHalf: number; walkF: number; walkB: number; dashF: number; dashB: number; throwRange: number;
}
export interface BodyCostCoeffs { heightUp: number; heightDown: number; armUp: number; armDown: number; legUp: number; legDown: number }

/** 手臂下限 0.90：0.85 的短臂和其他旋钮组合时偏差最大且方向稳定（见 docs/balance/bal-2-body.md），收掉一档 */
export const BODY_RANGE = { height: [850, 1200], arm: [900, 1150], leg: [850, 1150] } as const;
export const BODY_STEP = 50;
export const STANDARD_BODY: Body = { height: 1000, arm: 1000, leg: 1000, wings: false, tail: false };

/** 向零截断的整除（与 sim 的 idiv 相同；Python 侧用 tdiv，不能用 //） */
const div = (a: number, b: number) => Math.trunc(a / b);

const knob = (k: keyof typeof BODY_RANGE) => z.number().finite().refine(v => {
  const p = v * 1000;
  const r = Math.round(p);
  return Math.abs(p - r) < 1e-6 && r % BODY_STEP === 0 && r >= BODY_RANGE[k][0] && r <= BODY_RANGE[k][1];
}, { message: `${BODY_RANGE[k][0] / 1000}–${BODY_RANGE[k][1] / 1000}，步长 0.05` });

/**
 * 有效攻击距离是乘积（身高 × 手臂、身高 × 腿），单个旋钮的线性成本表达不了两者叠加；
 * 所以两个乘积都限制在这个范围内，排除"又矮又短臂"（0.72）、"又高又长臂"（1.38）这类极端组合。
 * 上限取 1.20 而不是 1.15，是为了让身高 1.20 配标准四肢仍然合法。
 */
export const BODY_PRODUCT = [850, 1200] as const;
/** 千分整数的体型违反乘积限制时返回说明，否则 null */
export function bodyProductError(h: number, a: number, l: number): string | null {
  const [lo, hi] = BODY_PRODUCT;
  const bad = (p: number) => p < lo * 1000 || p > hi * 1000;
  const fmt = (p: number) => (p / 1_000_000).toFixed(2);
  if (bad(h * a)) return `身高 × 手臂 = ${fmt(h * a)}，必须在 ${lo / 1000}–${hi / 1000}（太矮就不能再短臂，太高就不能再长臂）`;
  if (bad(h * l)) return `身高 × 腿长 = ${fmt(h * l)}，必须在 ${lo / 1000}–${hi / 1000}（太矮就不能再短腿，太高就不能再长腿）`;
  return null;
}
const productCheck = (b: { height: number; arm: number; leg: number }, ctx: z.RefinementCtx) => {
  const e = bodyProductError(b.height, b.arm, b.leg);
  if (e) ctx.addIssue({ code: z.ZodIssueCode.custom, message: e });
};
const pm = (v: number | undefined) => (v === undefined ? 1000 : Math.round(v * 1000));

/** manifest.json 里的写法（小数） */
export const bodyInputSchema = z.object({
  height: knob('height').optional(), arm: knob('arm').optional(), leg: knob('leg').optional(),
  wings: z.boolean().optional(), tail: z.boolean().optional(),
}).strict().superRefine((b, ctx) => productCheck({ height: pm(b.height), arm: pm(b.arm), leg: pm(b.leg) }, ctx));

const permille = (k: keyof typeof BODY_RANGE) => z.number().int().refine(v => v % BODY_STEP === 0 && v >= BODY_RANGE[k][0] && v <= BODY_RANGE[k][1], { message: `${BODY_RANGE[k][0]}–${BODY_RANGE[k][1]}（千分），步长 ${BODY_STEP}` });
/** frames.json 里的写法（千分整数，由烘焙器写入） */
export const bodyFileSchema = z.object({ height: permille('height'), arm: permille('arm'), leg: permille('leg'), wings: z.boolean(), tail: z.boolean() }).strict().superRefine(productCheck);

export function toBody(raw: z.infer<typeof bodyInputSchema> | undefined): Body {
  const k = (v: number | undefined) => (v === undefined ? 1000 : Math.round(v * 1000));
  return { height: k(raw?.height), arm: k(raw?.arm), leg: k(raw?.leg), wings: raw?.wings ?? false, tail: raw?.tail ?? false };
}

export const isStandardShape = (b: Body): boolean => b.height === 1000 && b.arm === 1000 && b.leg === 1000;
export const isStandardBody = (b: Body): boolean => isStandardShape(b) && !b.wings && !b.tail;

export function bodyStats(b: Body): BodyStats {
  const { height: h, arm: a, leg: l } = b;
  const top = div((1800 + div(850 * (l - 1000), 1000)) * h, 1000); // 头顶高度（mm）
  const hr = div(top * 1000, 1800);
  const speed = div((1000 + div(l - 1000, 2)) * 1000, h);
  const sz = (v: number, k: number) => div(v * k, 1000);
  const w = sz(600, h);
  return {
    // 站立框按头顶高度（含腿长）；蹲下、空中时腿是折叠的，只随身高缩放
    hurt: { stand: { w, h: sz(1700, hr) }, crouch: { w, h: sz(1100, h) }, air: { w, h: sz(1400, h) } },
    pushHalf: sz(250, h),
    walkF: sz(40, speed), walkB: sz(32, speed), dashF: sz(1500, speed), dashB: sz(1200, speed),
    throwRange: div(900 * h * a, 1_000_000),
  };
}
export const STANDARD_STATS: BodyStats = bodyStats(STANDARD_BODY);

export function bodyCost(b: Body, c: BodyCostCoeffs): number {
  const part = (v: number, up: number, down: number) => (v > 1000 ? div(v - 1000, BODY_STEP) * up : div(1000 - v, BODY_STEP) * down);
  return part(b.height, c.heightUp, c.heightDown) + part(b.arm, c.armUp, c.armDown) + part(b.leg, c.legUp, c.legDown);
}
