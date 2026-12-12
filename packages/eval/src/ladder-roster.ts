import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { ROSTER, ROSTER_BALANCE } from '@arena/agent-kit';
import { loadPack, resolveBrain } from '@arena/harness';
import { FROZEN_BALANCE } from '@arena/spec';
import { loadAnchors } from './anchors';
import type { LadderFighter } from './ladder';
import type { Board, VersionEntry } from './publish';

interface PublishedFighter { id: string; files: string[] }
interface CustomFighter extends PublishedFighter { name: string; model: string; effort?: string }
interface Candidate {
  fighter: LadderFighter;
  placement: number;
  campaign: string;
  group: number;
}

const GROUP = { season: 0, testSeason: 1, otherCampaign: 2, custom: 3, anchor: 4, public: 5 };
const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const compareKey = (a: Candidate, b: Candidate) => a.fighter.key.localeCompare(b.fighter.key, 'en');
const seasonOf = (campaign: string) => Number(/^s(\d+)-/.exec(campaign)?.[1]) || null;

export function ladderAssetDir(publicDir: string, base: string): string {
  const target = resolve(publicDir, ...base.split('/').filter(Boolean).map(decodeURIComponent));
  const path = relative(publicDir, target);
  if (!path || path.startsWith('..') || isAbsolute(path)) {
    throw new Error(`无效的天梯资源地址：${base}`);
  }
  return target;
}

function loadFighter(publicDir: string, base: string, files: string[], balance: string | null, brain: string) {
  const pack = loadPack(ladderAssetDir(publicDir, base), { published: true, legacy: true, balance: balance ?? undefined });
  const resolved = resolveBrain(pack, brain);
  return {
    manifest: pack.manifest,
    resource: { base, files, balance, brain, packHash: pack.packHash, brainHash: resolved.hash, strategy: resolved.strategy },
  };
}

export function loadLadderRoster(publicDir: string): LadderFighter[] {
  const campaigns = readJson<string[]>(join(publicDir, 'campaigns', 'index.json'));
  const candidates: Candidate[] = [];
  const anchors = new Set<string>();
  const anchorBalances = new Map(loadAnchors().map(anchor => [`anchor:${anchor.id}`, anchor.balance ?? FROZEN_BALANCE]));
  for (const campaign of [...campaigns].sort((a, b) => (seasonOf(b) ?? 0) - (seasonOf(a) ?? 0) || b.localeCompare(a, 'en'))) {
    const root = join(publicDir, 'campaigns', campaign);
    const versions = readJson<VersionEntry[]>(join(root, 'versions.json'));
    if (!versions.length) throw new Error(`战役 ${campaign} 缺少已发布版本`);
    const v = Math.max(...versions.map(version => version.v));
    const board = readJson<Board>(join(root, `v${v}`, 'board.json'));
    const published = new Map(readJson<PublishedFighter[]>(join(root, `v${v}`, 'fighters.json')).map(entry => [entry.id, entry]));
    const entries = board.works.filter(work => work.kind === 'entry')
      .sort((a, b) => b.own.rate - a.own.rate || a.key.localeCompare(b.key));
    const anchorWorks = board.works.filter(work => work.kind === 'anchor');
    // 镜像 AI 战役里的报名和通用 AI 基线都驾驶同一个公共角色。
    const mirror = anchorWorks.some(work => work.key.startsWith('baseline/'));
    for (const [index, work] of [...entries, ...anchorWorks].entries()) {
      const anchor = work.kind === 'anchor';
      const baseline = work.key.startsWith('baseline/');
      const key = anchor ? work.key.replace('/', ':') : `${campaign}:${work.entryId}`;
      if (anchor && anchors.has(key)) continue;
      const entry = published.get(work.entryId);
      if (!entry) throw new Error(`${campaign} v${v} 缺角色：${work.entryId}`);
      const season = anchor ? null : seasonOf(campaign);
      const balance = anchor && !baseline
        ? anchorBalances.get(key) ?? FROZEN_BALANCE
        : mirror ? ROSTER_BALANCE : board.snapshot.tournament?.own.balance ?? null;
      const brain = baseline ? `generic:${work.key.slice('baseline/'.length)}` : 'self';
      const base = `/campaigns/${encodeURIComponent(campaign)}/v${v}/fighters/${encodeURIComponent(entry.id)}/`;
      const { resource } = loadFighter(publicDir, base, entry.files, balance, brain);
      const contestant = board.contestants.find(item => item.id === work.contestant);
      const model = contestant ? contestant.model.split('/').at(-1)! : work.author?.model ?? null;
      const campaignGroup = season === null ? GROUP.otherCampaign : season === 1 ? GROUP.testSeason : GROUP.season;
      candidates.push({
        fighter: { key, name: work.name, model, season, resource },
        campaign, group: anchor ? GROUP.anchor : campaignGroup, placement: index + 1,
      });
      if (anchor) anchors.add(key);
    }
  }

  const customIndex = join(publicDir, 'custom', 'index.json');
  const custom = existsSync(customIndex) ? readJson<CustomFighter[]>(customIndex) : [];
  for (const fighter of custom) {
    const { resource } = loadFighter(publicDir, `/custom/${encodeURIComponent(fighter.id)}/`, fighter.files, null, 'self');
    candidates.push({
      fighter: { key: `custom:${fighter.id}`, name: fighter.name, model: fighter.model, season: null, resource },
      campaign: '', group: GROUP.custom, placement: 0,
    });
  }
  for (const fighter of readJson<PublishedFighter[]>(join(publicDir, 'fighters', 'index.json'))) {
    const balance = ROSTER.some(entry => entry.id === fighter.id) ? ROSTER_BALANCE : null;
    const { resource, manifest } = loadFighter(publicDir, `/fighters/${encodeURIComponent(fighter.id)}/`, fighter.files, balance, 'self');
    candidates.push({
      fighter: { key: fighter.id, name: manifest?.name ?? fighter.id, model: manifest?.author?.model ?? null, season: null, resource },
      campaign: '', group: GROUP.public, placement: 0,
    });
  }

  candidates.sort((a, b) => a.group - b.group || (a.group <= GROUP.testSeason
    ? a.placement - b.placement || b.fighter.season! - a.fighter.season! || a.campaign.localeCompare(b.campaign, 'en')
    : compareKey(a, b)));
  return candidates.map(candidate => candidate.fighter);
}
