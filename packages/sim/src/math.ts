export const idiv = (a: number, b: number): number => Math.trunc(a / b);
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
/** total 平均分成 n 份时第 k 份（k 从 1 开始）的整数量；n 份之和恰好等于 total */
export const share = (total: number, n: number, k: number): number => idiv(total * k, n) - idiv(total * (k - 1), n);
