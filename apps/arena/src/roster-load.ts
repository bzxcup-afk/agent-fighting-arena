import { t } from './i18n';
import { buildRoster, campaignItems, customItems, localItems, type Meta, type RosterItem } from './duel-roster';
import { campaignIndex, campaignList, customIndex, campaignVersions, fighterBase, fighterIndex, loadBoard, pickVersion, type FighterEntry } from './load';

export async function manifestMeta(e: FighterEntry): Promise<Meta | null> {
  if (!e.files.includes('manifest.json')) return null;
  try {
    const r = await fetch(fighterBase(e) + 'manifest.json');
    return r.ok ? ((await r.json()) as Meta) : null;
  } catch {
    return null;
  }
}

/** 所有角色：本地 fighters/ + 每个已发布战役的最新版本（某个战役读不出来就跳过并记一条提示） */
export async function loadRoster(): Promise<{ roster: RosterItem[]; warnings: string[] }> {
  const warnings: string[] = [];
  const local = await fighterIndex();
  const meta = new Map(await Promise.all(local.map(async e => [e.id, await manifestMeta(e)] as const)));
  const names = await campaignList().catch(() => [] as string[]);
  // 新战役在前：锚点 / 基线重复时留最新那份
  const groups = await Promise.all([...names].reverse().map(async name => {
    try {
      const v = pickVersion(await campaignVersions(name), null);
      const ref = { name, v };
      const [entries, board] = await Promise.all([campaignIndex(ref), loadBoard(ref)]);
      return campaignItems(name, v, board.snapshot.tournament?.own.rules ?? null, entries, board.works, board.contestants, board.snapshot.tournament?.own.balance ?? null);
    } catch (e) {
      warnings.push(t("战役 {0} 没能读出来，已跳过：{1}", name, (e as Error).message));
      return [];
    }
  }));
  const custom = customItems(await customIndex());
  return { roster: buildRoster(localItems(local, meta), groups, custom), warnings };
}
