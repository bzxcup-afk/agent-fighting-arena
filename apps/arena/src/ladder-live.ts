import type { MatchRecord } from '@arena/harness';
import { t } from './i18n';
import type { GameOptions, PreparedSide } from './ladder-model';
import { setNavCollapsed } from './nav';
import { startPlay } from './play';

interface LadderLiveOptions extends GameOptions {
  sides: [PreparedSide, PreparedSide];
  brains: [string | undefined, string];
  player: boolean;
  seed: number;
  stage: string | null;
  message: string | null;
}

export async function playLadderLive(root: HTMLElement, options: LadderLiveOptions): Promise<MatchRecord | null> {
  const { sides: [p1, p2], player, message, ...game } = options;
  root.hidden = true;
  document.body.dataset.mode = player ? 'ladder-climb-live' : 'ladder-live';
  setNavCollapsed(true);
  const controller = new AbortController();
  const overlay = document.getElementById('ladder-live-status')!;
  overlay.textContent = message;
  const exit = document.createElement('button');
  exit.textContent = player ? t("退出本场") : t("退出观战");
  overlay.append(' ', exit);
  overlay.hidden = false;
  try {
    return await new Promise<MatchRecord | null>((resolve, reject) => {
      const cancel = () => resolve(null);
      exit.addEventListener('click', cancel, { once: true });
      addEventListener('keydown', event => {
        if (event.code === 'Escape') cancel();
      }, { signal: controller.signal });
      startPlay({
        ...game, entries: [p1.entry, p2.entry], fighters: [p1.fighter, p2.fighter],
        human: [player, false], signal: controller.signal, onExit: cancel, onFinish: resolve,
      }).catch(reject);
    });
  } finally {
    controller.abort();
    overlay.hidden = true;
    document.body.dataset.mode = 'ladder';
    root.hidden = false;
    setNavCollapsed(false);
  }
}
