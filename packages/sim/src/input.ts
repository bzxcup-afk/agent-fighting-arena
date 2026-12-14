import { RULES } from './rules';

export const BTN = { L: 1, H: 2, SP: 4, G: 8 } as const;
export type Button = keyof typeof BTN;
const BUTTONS = Object.keys(BTN) as Button[];

/** dir 用小键盘记法 1–9，屏幕绝对方向（6 = 屏幕右）；buttons 为 BTN 位掩码 */
export interface FrameInput { dir: number; buttons: number }
export const NEUTRAL: FrameInput = { dir: 5, buttons: 0 };

/** 把外部输入（可能来自 AI 脚本）规整成合法值：方向必须是 1–9 的整数，否则视为中立；按键只保留低 4 位 */
export const sanitizeInput = (i: FrameInput): FrameInput => ({
  dir: Number.isInteger(i.dir) && i.dir >= 1 && i.dir <= 9 ? i.dir : 5,
  buttons: Number.isInteger(i.buttons) ? i.buttons & 15 : 0,
});

/** 转成相对朝向的方向：6 = 向前，4 = 向后 */
export const relDir = (dir: number, facing: 1 | -1): number =>
  facing === 1 ? dir : dir + (dir % 3 === 1 ? 2 : dir % 3 === 0 ? -2 : 0);

export interface InputState {
  prevButtons: number;
  prevRel: number;
  /** 最近一次按下的有效帧号 */
  press: Record<Button, number>;
  /** 最近一次被消费的那次按下的帧号 */
  used: Record<Button, number>;
  lastTap6: number;
  lastTap4: number;
  /** 本帧的相对方向 */
  dir: number;
  /** 本帧识别出的冲刺：6 前冲，4 后冲，0 无 */
  dash: 0 | 6 | 4;
  /** 最近一次按下 L 时是否按着上方向（7 / 8 / 9）；rules-0.6 用它识别缓冲的中跳 */
  upL: boolean;
}

const rec = (v: number): Record<Button, number> => ({ L: v, H: v, SP: v, G: v });
export const newInputState = (): InputState => ({
  prevButtons: 0, prevRel: 5, press: rec(-999), used: rec(-999), lastTap6: -999, lastTap4: -999, dir: 5, dash: 0, upL: false,
});

/** 每个真实帧调用（打击停顿期间也调用）。af 是有效帧计数，打击停顿期间不增长，所以停顿期间的按键会被保留下来 */
export function feedInput(s: InputState, inp: FrameInput, facing: 1 | -1, af: number): void {
  const rel = relDir(inp.dir, facing);
  for (const k of BUTTONS) if (inp.buttons & BTN[k] && !(s.prevButtons & BTN[k])) s.press[k] = af;
  if (inp.buttons & BTN.L && !(s.prevButtons & BTN.L)) s.upL = rel >= 7;
  s.dash = 0;
  if (rel === 6 && s.prevRel !== 6) {
    if (af - s.lastTap6 <= RULES.dashWindow) { s.dash = 6; s.lastTap6 = -999; } else s.lastTap6 = af;
  }
  if (rel === 4 && s.prevRel !== 4) {
    if (af - s.lastTap4 <= RULES.dashWindow) { s.dash = 4; s.lastTap4 = -999; } else s.lastTap4 = af;
  }
  s.prevButtons = inp.buttons;
  s.prevRel = rel;
  s.dir = rel;
}

export const available = (s: InputState, b: Button, af: number): boolean => s.press[b] > s.used[b] && af - s.press[b] < RULES.buffer;
export const consume = (s: InputState, b: Button): void => { s.used[b] = s.press[b]; };
/** 作废缓冲里所有已按下、未用掉的键 */
export const clearBuffer = (s: InputState, keep: readonly Button[] = []): void => { for (const b of BUTTONS) if (!keep.includes(b)) s.used[b] = Math.max(s.used[b], s.press[b]); };
/** 起身作废普通技和投：只留 SP，以及与 SP 同按、构成超杀的 H */
export const clearNormals = (s: InputState): void => {
  const superH = s.press.SP > s.used.SP && Math.abs(s.press.SP - s.press.H) <= RULES.simul;
  clearBuffer(s, superH ? ['SP', 'H'] : ['SP']);
};
