import { fighterIndex } from './load';
import { mountMenu } from './menu';
import { startPlay } from './play';
import { startReplay } from './replay-ui';

const errorBox = document.getElementById('error')!;
const showError = (msg: string) => { errorBox.hidden = false; errorBox.textContent = msg; };

async function main(): Promise<void> {
  const q = new URLSearchParams(location.search);
  const index = await fighterIndex();
  mountMenu(index, q);
  const mode = q.get('mode') ?? 'local';
  if (mode === 'replay') return startReplay(q, index);
  if (mode !== 'local' && mode !== 'cpu' && mode !== 'watch') throw new Error(`未知模式 "${mode}"：可用 local、cpu、watch、replay`);
  document.body.dataset.mode = mode;
  return startPlay(mode, q, index);
}

main().catch(e => showError((e as Error).message));
