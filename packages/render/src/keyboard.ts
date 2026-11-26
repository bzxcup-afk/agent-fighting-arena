import { BTN, type FrameInput } from '@arena/sim';

export interface KeyMap {
  up: string[]; down: string[]; left: string[]; right: string[];
  L: string[]; H: string[]; SP: string[]; G: string[];
}

export const P1_KEYS: KeyMap = {
  up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'],
  L: ['KeyJ'], H: ['KeyK'], SP: ['KeyL'], G: ['KeyU'],
};
export const P2_KEYS: KeyMap = {
  up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'],
  L: ['Numpad1', 'Comma'], H: ['Numpad2', 'Period'], SP: ['Numpad3', 'Slash'], G: ['Numpad0', 'KeyM'],
};
export const GAME_KEYS: ReadonlySet<string> = new Set([P1_KEYS, P2_KEYS].flatMap(m => Object.values(m).flat()));

const BUTTONS = ['L', 'H', 'SP', 'G'] as const;

/** dir = 5 + x + 3y（小键盘记法，屏幕绝对方向）；相反方向同时按互相抵消 */
export function readInput(down: ReadonlySet<string>, map: KeyMap): FrameInput {
  const any = (codes: string[]) => codes.some(c => down.has(c));
  const x = (any(map.right) ? 1 : 0) - (any(map.left) ? 1 : 0);
  const y = (any(map.up) ? 1 : 0) - (any(map.down) ? 1 : 0);
  let buttons = 0;
  for (const b of BUTTONS) if (any(map[b])) buttons |= BTN[b];
  return { dir: 5 + x + 3 * y, buttons };
}

/** 记录按住的键；两次采样之间"按下又松开"的点按也保留到下一次采样，避免快速点按丢失 */
export class KeyTracker {
  private readonly held = new Set<string>();
  private readonly tapped = new Set<string>();

  key(code: string, pressed: boolean): boolean {
    if (!GAME_KEYS.has(code)) return false;
    if (pressed) { this.held.add(code); this.tapped.add(code); } else this.held.delete(code);
    return true;
  }

  sample(): Set<string> {
    const s = new Set([...this.held, ...this.tapped]);
    this.tapped.clear();
    return s;
  }

  clear(): void { this.held.clear(); this.tapped.clear(); }
}
