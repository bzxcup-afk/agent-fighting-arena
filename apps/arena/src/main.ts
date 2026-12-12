import { startBoard } from './board-ui';
import { P1_KEYS, P2_KEYS, parseLook, setLook } from '@arena/render';
import { startBlind } from './blind-ui';
import { startCharacter } from './character-ui';
import { helpHtml } from './controls';
import { startFight } from './fight-ui';
import { customItems } from './duel-roster';
import { blindIndex, campaignIndex, customIndex, fighterIndex, loadBoard, resolveCampaign } from './load';
import { mountMenu } from './menu';
import { mountNav } from './nav';
import { startLegacyPlay } from './play';
import { startPreview } from './preview-mode';
import { startReplay } from './replay-ui';
import { startRoster } from './roster-ui';
import { navCollapsed, pageTitle, routeOf } from './routes';
import { startWork } from './work-ui';
import { language, translateText } from './i18n';

const errorBox = document.getElementById('error')!;
const showError = (msg: string) => { errorBox.hidden = false; errorBox.textContent = msg; };

async function main(): Promise<void> {
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    node.textContent = translateText(node.textContent ?? '');
  }
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n-title]')) {
    node.title = translateText(node.title);
  }
  const q = new URLSearchParams(location.search);
  setLook(parseLook(q.get('look')));
  if (import.meta.env.DEV && q.get('mode') === 'impact-lab') return (await import('./impact-lab')).startImpactLab(q);
  const route = routeOf(q);
  document.title = pageTitle(route);
  document.getElementById('help')!.innerHTML = helpHtml(P1_KEYS, P2_KEYS);
  mountNav(route, q, { collapsed: navCollapsed(route, q) });
  if (route === 'roster') return startRoster();
  if (route === 'character') return startCharacter(q);
  if (route === 'fight') return startFight(q);
  if (route === 'board') return startBoard(q);
  if (route === 'work') return startWork(q);
  if (route === 'blind') return startBlind(q);
  if (route === 'ladder') return (await import('./ladder-ui')).startLadder(q);
  if (route === 'replay' && q.has('ladderMatch')) return (await import('./ladder-replay')).startLadderReplay(q);
  const blindCamp = q.get('blind');
  if (route === 'preview' && blindCamp) return startPreview(q, await blindIndex(blindCamp));
  const campaign = q.get('campaign');
  const ref = campaign ? await resolveCampaign(campaign, q.get('v')) : null;
  const index = ref ? await campaignIndex(ref) : await fighterIndex();
  // 定制角色用 p1=custom:<id> 预览
  if (route === 'preview') return startPreview(q, [...index, ...customItems(await customIndex()).map(c => c.entry)]);
  if (route === 'replay') { await startReplay(q, index, ref ? { ref, board: await loadBoard(ref) } : null); return; }
  mountMenu(index, q); // Esc 设置菜单只在旧 local / cpu / watch 网址下保留
  document.body.dataset.mode = route;
  return startLegacyPlay(route, q, index);
}

main().catch(e => {
  console.error(e);
  const msg = (e as Error).message;
  if (new URLSearchParams(location.search).get('mode') === 'preview') document.body.dataset.error = msg;
  showError(msg);
});
