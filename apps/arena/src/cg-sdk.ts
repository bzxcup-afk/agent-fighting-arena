/**
 * 轻量 CrazyGames HTML5 SDK 封装：
 * - Basic Launch 未加载 SDK 时完全安全降级为空操作；
 * - 若宿主注入了 window.CrazyGames.SDK，则自动上报生命周期并同步平台静音状态。
 */

interface CrazyGamesSDK {
  init?: () => Promise<void>;
  game?: {
    gameplayStart?: () => void;
    gameplayStop?: () => void;
    happytime?: () => void;
    settings?: { muteAudio?: boolean };
    addSettingsChangeListener?: (cb: (settings: { muteAudio?: boolean }) => void) => void;
  };
}

function getSdk(): CrazyGamesSDK | null {
  const w = globalThis as unknown as { CrazyGames?: { SDK?: CrazyGamesSDK } };
  return w.CrazyGames?.SDK ?? null;
}

export async function initCrazyGamesSdk(onMuteChange?: (muted: boolean) => void): Promise<void> {
  const sdk = getSdk();
  if (!sdk) return;
  try {
    await sdk.init?.();
    if (onMuteChange) {
      if (typeof sdk.game?.settings?.muteAudio === 'boolean') {
        onMuteChange(sdk.game.settings.muteAudio);
      }
      sdk.game?.addSettingsChangeListener?.(s => {
        if (typeof s.muteAudio === 'boolean') onMuteChange(s.muteAudio);
      });
    }
  } catch {
    // 非 CrazyGames 环境或 SDK 未就绪时静默忽略
  }
}

export function notifyGameplayStart(): void {
  try { getSdk()?.game?.gameplayStart?.(); } catch { /* ignore */ }
}

export function notifyGameplayStop(): void {
  try { getSdk()?.game?.gameplayStop?.(); } catch { /* ignore */ }
}

export function notifyHappytime(): void {
  try { getSdk()?.game?.happytime?.(); } catch { /* ignore */ }
}
