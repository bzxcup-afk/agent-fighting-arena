import { t } from './i18n';
import { ladderGameResult, ladderHref, LADDER_STORAGE, loadLadderSide, loadOfficialLadder, parseSandbox, runLadderDuel } from './ladder-model';
import { startReplay } from './replay-ui';

export async function startLadderReplay(q: URLSearchParams): Promise<void> {
  const loading = document.getElementById('ladder-live-status')!;
  loading.hidden = false;
  loading.textContent = t("正在验证并生成天梯回放…");
  const local = q.get('ladderSource') === 'sandbox';
  const board = q.get('board');
  const back = document.createElement('a');
  back.id = 'board-back';
  back.href = ladderHref('history', board === 'local' || board === 'official' ? board : local ? 'local' : 'official', q.get('round') ?? undefined);
  back.textContent = t("← 返回天梯战绩");
  document.body.append(back);
  try {
    const state = local
      ? parseSandbox(localStorage.getItem(LADDER_STORAGE))?.state
      : (await loadOfficialLadder()).state;
    const match = state?.matches.find(item => item.id === q.get('ladderMatch'));
    const attempt = Number(q.get('attempt') ?? '1');
    const game = Number.isSafeInteger(attempt) ? match?.games[attempt - 1] : undefined;
    if (!match || !game) throw new Error(t("找不到这条天梯战绩。"));
    const challenger = { key: match.challengerKey, resource: match.challengerResource };
    const defender = { key: match.defenderKey, resource: match.defenderResource };
    const sides = game.p1 === 'challenger' ? [challenger, defender] as const : [defender, challenger] as const;
    const [first, second] = await Promise.all(sides.map(loadLadderSide));
    const record = await runLadderDuel(first!, second!, [sides[0].resource.brain, sides[1].resource.brain], game.seed, match);
    const result = ladderGameResult(record);
    if (result.checkpoint !== game.checkpoint || result.winner !== game.winner) throw new Error(t("回放校验失败，当前资源或引擎与战绩不一致。"));
    const replayQ = new URLSearchParams();
    for (const key of ['stage', 'fx']) if (q.has(key)) replayQ.set(key, q.get(key)!);
    const replay = await startReplay(replayQ, [first!.entry, second!.entry]);
    await replay.load(record);
    replay.play();
  } finally {
    loading.hidden = true;
  }
}
