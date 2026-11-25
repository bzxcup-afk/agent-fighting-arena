import { frameAdvantage } from './balance';
import { isNormal, isSpecial, type Slot } from './slots';
import type { CompiledMove } from './types';

/** 连段超过 90 帧后，受击硬直会递减到这个下限；无限连检查按这个最坏情况来判断 */
export const HITSTUN_FLOOR = 6;

/**
 * 在"取消"和"按硬直下限计算的目押连接"两类边上找环。
 * 空中普通技 j.H 只能作为连段起手，不参与环的检测。
 */
export function findInfiniteCombo(moves: Partial<Record<Slot, CompiledMove>>): Slot[] | null {
  const slots = (Object.keys(moves) as Slot[]).filter(s => s !== 'j.H');
  const edges = new Map<Slot, Slot[]>();
  for (const a of slots) {
    const A = moves[a]!;
    const out: Slot[] = [];
    for (const b of slots) {
      const B = moves[b]!;
      const cancel = (isNormal(a) && isSpecial(b) && !!A.cancel?.includes('special'))
        || (a !== 'super' && b === 'super' && !!A.cancel?.includes('super'));
      const link = A.knockdown === 'none' && frameAdvantage(Math.min(A.hitstun, HITSTUN_FLOOR), A) > B.startup;
      if (cancel || link) out.push(b);
    }
    edges.set(a, out);
  }
  const state = new Map<Slot, 1 | 2>();
  const stack: Slot[] = [];
  const dfs = (s: Slot): Slot[] | null => {
    state.set(s, 1);
    stack.push(s);
    for (const n of edges.get(s)!) {
      if (state.get(n) === 1) return [...stack.slice(stack.indexOf(n)), n];
      if (!state.has(n)) {
        const c = dfs(n);
        if (c) return c;
      }
    }
    stack.pop();
    state.set(s, 2);
    return null;
  };
  for (const s of slots) {
    if (!state.has(s)) {
      const c = dfs(s);
      if (c) return c;
    }
  }
  return null;
}
