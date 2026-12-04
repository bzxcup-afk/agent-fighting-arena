import { startBoard } from './board-ui';
import { campaignIndex, fighterIndex, loadBoard, resolveCampaign } from './load';
import { mountMenu } from './menu';
import { startLegacyPlay } from './play';
import { startPreview } from './preview-mode';
import { startWork } from './work-ui';
import { startBlind } from './blind-ui';
import { startReplay } from './replay-ui';
import { startFight } from './fight-ui';

const errorBox = document.getElementById('error')!;
const showError = (msg: string) => { errorBox.hidden = false; errorBox.textContent = msg; };

async function main(): Promise<void> {
  const q = new URLSearchParams(location.search);
  const mode = q.get('mode') ?? 'local';
  const campaign = q.get('campaign');
  if (mode === 'board') return startBoard(q);
  if (mode === 'work') return startWork(q);
  if (mode === 'blind') return startBlind(q);
  const ref = campaign ? await resolveCampaign(campaign, q.get('v')) : null;
  const index = ref ? await campaignIndex(ref) : await fighterIndex();
  if (mode === 'preview') return startPreview(q, index);
  mountMenu(index, q);
  if (mode === 'duel' || mode === 'fight') return startFight(q);
  if (mode === 'replay') { await startReplay(q, index, ref ? { ref, board: await loadBoard(ref) } : null); return; }
  if (mode !== 'local' && mode !== 'cpu' && mode !== 'watch') throw new Error(`未知模式 "${mode}"：可用 local、cpu、watch、duel、replay、preview、board、work、blind`);
  document.body.dataset.mode = mode;
  return startLegacyPlay(mode, q, index);
}

main().catch(e => {
  const msg = (e as Error).message;
  if (new URLSearchParams(location.search).get('mode') === 'preview') document.body.dataset.error = msg;
  showError(msg);
});
