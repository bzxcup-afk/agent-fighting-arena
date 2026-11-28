import { fighterIndex } from './load';
import { mountMenu } from './menu';
import { startPlay } from './play';
import { startPreview } from './preview-mode';
import { startReplay } from './replay-ui';

const errorBox = document.getElementById('error')!;
const showError = (msg: string) => { errorBox.hidden = false; errorBox.textContent = msg; };

async function main(): Promise<void> {
  const q = new URLSearchParams(location.search);
  const mode = q.get('mode') ?? 'local';
  const index = await fighterIndex();
  if (mode === 'preview') return startPreview(q, index);
  mountMenu(index, q);
  if (mode === 'replay') return startReplay(q, index);
  if (mode !== 'local' && mode !== 'cpu' && mode !== 'watch') throw new Error(`未知模式 "${mode}"：可用 local、cpu、watch、replay、preview`);
  document.body.dataset.mode = mode;
  return startPlay(mode, q, index);
}

main().catch(e => {
  const msg = (e as Error).message;
  if (new URLSearchParams(location.search).get('mode') === 'preview') document.body.dataset.error = msg;
  showError(msg);
});
