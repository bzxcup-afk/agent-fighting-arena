import { list, t } from './i18n';
import { compileLegacyFighter, strategyDefaults, validateFx, validateManifest, type CompiledFighter, type FxFile, type Manifest, type MovesFile } from '@arena/spec';
import { sha256Hex } from '@arena/render';
import type { ArtResult, Board, VersionEntry } from '@arena/eval';
import type { CampaignRef } from './board-model';
import type { CustomEntry } from './duel-roster';

export interface FighterEntry { id: string; files: string[]; /** 产物目录 URL（战役作品）；缺省为 /fighters/<id>/ */ base?: string; /** 作品做出来时的平衡版本（战役参赛作品取自循环赛记录）；不知道时留空，rules-0.7 下按 bal-4 之前的角色补飞行道具帧 */ balance?: string }
export interface LoadedFighter {
  id: string; name: string; label: string; def: CompiledFighter; packHash: string;
  manifest: Manifest | null; brainSource: string | null; fx: FxFile | null; glbUrl: string;
}

export function normalizeBase(raw?: string): string {
  if (!raw) return '';
  return raw.trim().replace(/\/+$/, '');
}

/** 外部数据基址（用于将体积庞大的 /campaigns/* 拆分到 R2 / S3 等对象存储） */
export const DATA_BASE = normalizeBase(import.meta.env?.VITE_DATA_BASE);

/** 当配置了 DATA_BASE 时，将 /campaigns/* 路径重写到对象存储域名；其他静态路径保持同源 */
export function resolveDataUrl(path: string, dataBase = DATA_BASE): string {
  const base = normalizeBase(dataBase);
  if (!base || /^https?:\/\//i.test(path)) return path;
  if (path.startsWith('/campaigns/')) return `${base}${path}`;
  return path;
}

/** 顶栏显示名：角色名，有作者模型时加上"· 模型"（镜像战里两边同名，靠它分清是谁） */
export const displayName = (f: Pick<LoadedFighter, 'name' | 'manifest'>): string =>
  f.manifest?.author?.model ? `${f.name} · ${f.manifest.author.model}` : f.name;

async function text(url: string): Promise<string> {
  const r = await fetch(url, url.startsWith('/custom/') ? { cache: 'no-cache' } : undefined);
  if (!r.ok) throw new Error(t("读取 {0} 失败：HTTP {1}", url, r.status));
  return r.text();
}

export async function fighterIndex(): Promise<FighterEntry[]> {
  const raw = await text('/fighters/index.json').catch(() => { throw new Error(t("没有找到角色产物。请先运行：pnpm arena:prepare")); });
  const list = JSON.parse(raw) as FighterEntry[];
  if (!Array.isArray(list) || !list.length || typeof list[0] !== 'object') throw new Error(t("角色列表为空或是旧格式。请重新运行：pnpm arena:prepare"));
  return list;
}

/** 定制角色列表（arena:prepare 生成）；本机没下过单时为空——404，或开发服务器把缺的文件回退成 index.html */
export async function customIndex(): Promise<CustomEntry[]> {
  try {
    const r = await fetch('/custom/index.json');
    if (!r.ok) return [];
    const list = JSON.parse(await r.text()) as unknown;
    return Array.isArray(list) ? (list as CustomEntry[]) : [];
  } catch {
    return [];
  }
}

/** 角色产物目录的 URL */
export const fighterBase = (e: FighterEntry) => resolveDataUrl(e.base ?? `/fighters/${encodeURIComponent(e.id)}/`);

export async function loadFighter(e: FighterEntry): Promise<LoadedFighter> {
  const base = fighterBase(e);
  const has = (f: string) => e.files.includes(f);
  try {
    const [movesText, framesText] = await Promise.all([text(base + 'moves.json'), text(base + 'frames.json')]);
    const moves = JSON.parse(movesText) as MovesFile;
    const frames = JSON.parse(framesText);
    const def = compileLegacyFighter(e.id, moves, frames, e.balance);
    // 本地角色重建后路径不变，按烘焙时的模型哈希区分缓存。
    const revision = base.startsWith('/custom/') && frames.glbHash ? '?v=' + encodeURIComponent(frames.glbHash) : '';
    let manifest: Manifest | null = null;
    if (has('manifest.json')) {
      const v = validateManifest(JSON.parse(await text(base + 'manifest.json')));
      if (!v.ok) throw new Error(t("清单不合法：") + "\n" + v.errors.map(x => `${x.path}: ${x.allowed}`).join('\n'));
      manifest = v.manifest;
    }
    let fx: FxFile | null = null;
    if (has('fx.json')) {
      const v = validateFx(JSON.parse(await text(base + 'fx.json')), moves);
      if (!v.ok) throw new Error(t("特效不合法：") + "\n" + v.errors.map(x => `${x.path}: ${x.allowed}`).join('\n'));
      fx = v.fx;
    }
    const brainSource = has('brain.js') ? await text(base + 'brain.js') : null;
    const author = manifest?.author ? ` · ${manifest.author.model} / ${manifest.author.host}` : '';
    return {
      id: e.id, name: manifest?.name ?? e.id, label: `${e.id}${author}`, def,
      packHash: await sha256Hex(movesText + '\n' + framesText),
      manifest, brainSource, fx, glbUrl: base + 'fighter.glb' + revision,
    };
  } catch (err) {
    throw new Error(t("角色 {0} 加载失败：\n{1}", e.id, (err as Error).message));
  }
}

const campaignRoot = (name: string) => resolveDataUrl(`/campaigns/${encodeURIComponent(name)}/`);
export const campaignBase = (r: CampaignRef) => `${campaignRoot(r.name)}v${r.v}/`;

/** 从已发布的版本里挑一个：不指定取最新；指定的版本不存在时报错并列出现有版本 */
export function pickVersion(versions: VersionEntry[], want: string | null): number {
  const have = versions.map(e => e.v).sort((a, b) => a - b);
  if (!have.length) throw new Error(t("这个战役还没有发布过版本。请先运行：pnpm eval publish <配置文件>"));
  if (want === null || want === '') return have[have.length - 1]!;
  const n = Number(want.replace(/^v/, ''));
  if (!have.includes(n)) throw new Error(t("没有版本 {0}（现有 {1}）", want, list(have.map(v => `v${v}`))));
  return n;
}
export async function campaignVersions(name: string): Promise<VersionEntry[]> {
  const raw = await text(campaignRoot(name) + 'versions.json').catch(() => { throw new Error(t("没有找到战役 \"{0}\"。请先运行：pnpm eval publish eval/campaigns/{1}.json", name, name)); });
  return JSON.parse(raw) as VersionEntry[];
}
export async function resolveCampaign(name: string, want: string | null): Promise<CampaignRef> {
  return { name, v: pickVersion(await campaignVersions(name), want) };
}
export async function campaignIndex(r: CampaignRef): Promise<FighterEntry[]> {
  return JSON.parse(await text(campaignBase(r) + 'fighters.json')) as FighterEntry[];
}
/** 盲评集（pnpm eval blind 生成）：条目 id 是别名 */
export async function blindIndex(name: string): Promise<FighterEntry[]> {
  const raw = await text(resolveDataUrl(`/campaigns/${encodeURIComponent(name)}/blind/index.json`)).catch(() => { throw new Error(t("战役 \"{0}\" 还没有盲评集。请先运行：pnpm eval blind eval/campaigns/{1}.json", name, name)); });
  return JSON.parse(raw) as FighterEntry[];
}
export async function loadBoard(r: CampaignRef): Promise<Board> {
  const b = JSON.parse(await text(campaignBase(r) + 'board.json')) as Board;
  if (b.version !== 2) throw new Error(t("战役 {0} v{1} 的 board.json 版本不受支持：{2}。请重新运行 pnpm eval publish", r.name, r.v, String(b.version)));
  return b;
}
/** 美术盲评结果（pnpm eval art 生成）；还没有时返回 null */
export async function loadArt(name: string): Promise<ArtResult | null> {
  const r = await fetch(resolveDataUrl(`/campaigns/${encodeURIComponent(name)}/art.json`));
  if (!r.ok) return null;
  try {
    const a = JSON.parse(await r.text()) as ArtResult;
    return a.version === 1 || a.version === 2 ? a : null; // v1 只有外形、好读两题
  } catch {
    return null;
  }
}
export async function campaignList(): Promise<string[]> {
  const raw = await text(resolveDataUrl('/campaigns/index.json')).catch(() => { throw new Error(t("还没有发布任何战役。请先运行：pnpm eval publish <配置文件>")); });
  return JSON.parse(raw) as string[];
}

export const ownStrategy = (f: LoadedFighter) => strategyDefaults(f.manifest);
