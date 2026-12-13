import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPool, poolEntryDir } from '@arena/agent-kit';
import { packHashOf } from '@arena/harness';
import { makeTestPack } from '@arena/spec/testing';
import { FROZEN_BALANCE } from '@arena/spec';
import { assertDisjoint, buildPool, buildPoolFromPicks, dirIdentity, forbiddenFromDirs, quotas, readCandidates, selectEntries, tierOf, type Candidate, type PoolPick } from '../src/practice';

const tmp = () => mkdtempSync(join(tmpdir(), 'evpool-'));
const BRAIN = (tag: string) => `export function init() {} export function decide() { return { dir: 5 }; } // ${tag}`;

/** 合成一个已发布战役：rates 里每个数是一个参赛作品的得分率；再加一个锚点（kind: anchor，不该成为候选） */
function publishedCampaign(publicDir: string, name: string, rates: number[], o: { body?: (i: number) => string; balance?: string } = {}) {
  const root = join(publicDir, 'campaigns', name);
  const v1 = join(root, 'v1');
  mkdirSync(join(v1, 'fighters'), { recursive: true });
  writeFileSync(join(root, 'versions.json'), JSON.stringify([{ v: 1, id: 'x', publishedAt: 't', publisher: null }]));
  const works = rates.map((rate, i) => {
    const entryId = `${name}-e${i + 1}`;
    const d = join(v1, 'fighters', entryId);
    mkdirSync(d, { recursive: true });
    const { moves, frames } = makeTestPack();
    writeFileSync(join(d, 'moves.json'), JSON.stringify(o.body ? { ...moves, tag: o.body(i) } : { ...moves }));
    writeFileSync(join(d, 'frames.json'), JSON.stringify({ ...frames, glbHash: `${name}-${i}` }));
    writeFileSync(join(d, 'fx.json'), '{}');
    writeFileSync(join(d, 'fighter.glb'), 'glb');
    writeFileSync(join(d, 'anim.json'), '{}');
    writeFileSync(join(d, 'brain.js'), BRAIN(`${name}-${i}`));
    writeFileSync(join(d, 'manifest.json'), JSON.stringify({ specVersion: '0.3', name: `角色${name}${i}`, author: { model: 'grok-4.6', host: 'grok' } }));
    return { key: `c/t/a${i + 1}`, entryId, kind: 'entry', name: `角色${name}${i}`, cost: { total: 500 + i, budget: 1000, costs: {} }, own: { rate } };
  });
  works.push({ key: 'anchor/a', entryId: 'anchor-a', kind: 'anchor', name: 'A', cost: null, own: { rate: 0.99 } } as never);
  writeFileSync(join(v1, 'board.json'), JSON.stringify({ works, snapshot: { tournament: { own: { rules: 'rules-0.5', ...(o.balance ? { balance: o.balance } : {}) } } } }));
  return publicDir;
}

describe('分档与名额', () => {
  it('得分率分档：≥0.6 强，<0.35 弱，其余中', () => {
    expect([0.883, 0.6, 0.599, 0.35, 0.349, 0.2].map(tierOf)).toEqual(['strong', 'strong', 'mid', 'mid', 'weak', 'weak']);
  });
  it('名额：8 个 = 强 3 / 中 3 / 弱 2；总和恒等于 size，每档至少 1', () => {
    expect(quotas(8)).toEqual({ strong: 3, mid: 3, weak: 2 });
    for (const n of [3, 4, 5, 6, 7, 8, 9, 10]) {
      const q = quotas(n);
      expect(q.strong + q.mid + q.weak).toBe(n);
      expect(Math.min(q.strong, q.mid, q.weak)).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('selectEntries', () => {
  const cand = (campaign: string, i: number, rate: number): Candidate => ({ campaign, v: 1, entryId: `${campaign}-${i}`, rate, rules: 'r', balance: 'bal-2', name: 'n', cost: null, dir: '/x' });
  const many = [...[0.9, 0.8, 0.7, 0.65].map((r, i) => cand('a', i, r)), ...[0.5, 0.4, 0.36].map((r, i) => cand('a', 10 + i, r)), ...[0.3, 0.2, 0.1].map((r, i) => cand('b', i, r)), ...[0.95, 0.45].map((r, i) => cand('b', 10 + i, r))];
  it('同样的输入和种子得到同样的选择；换种子可能不同；档位名额对得上', () => {
    const a = selectEntries(many, 8, 1);
    expect(selectEntries(many, 8, 1)).toEqual(a);
    const count = (t: string) => a.filter(x => x.tier === t).length;
    expect([count('strong'), count('mid'), count('weak')]).toEqual([3, 3, 2]);
    expect(new Set(a.map(x => x.entryId)).size).toBe(8);
  });
  it('某档不够：从还有剩余的档里补；候选不够 size 或缺整个一档：报错', () => {
    const noWeak = many.filter(c => c.rate >= 0.35);
    // 没有绝对意义上的弱档：改按候选内排名三分位分档，仍能凑出强中弱各有的 8 个
    const rel = selectEntries(noWeak, 8, 1);
    expect(rel).toHaveLength(8);
    expect(new Set(rel.map(x => x.tier))).toEqual(new Set(['strong', 'mid', 'weak']));
    expect(() => selectEntries(many.slice(0, 5), 8, 1)).toThrow(/凑不够/);
    const fewMid = many.filter(c => !(c.rate >= 0.35 && c.rate < 0.6) || c.rate === 0.5);
    expect(selectEntries(fewMid, 8, 1)).toHaveLength(8);
  });
});

describe('readCandidates', () => {
  it('取最新版本榜里的参赛作品，不含锚点', () => {
    const pub = publishedCampaign(tmp(), 'c1', [0.9, 0.5, 0.2]);
    const c = readCandidates('c1', pub);
    expect(c.map(x => x.entryId)).toEqual(['c1-e1', 'c1-e2', 'c1-e3']);
    expect(c[0]).toMatchObject({ rate: 0.9, rules: 'rules-0.5', cost: { total: 500, budget: 1000 }, v: 1 });
  });
});

describe('buildPool', () => {
  const base = () => {
    const pub = tmp();
    publishedCampaign(pub, 'c1', [0.9, 0.8, 0.7, 0.5, 0.4]);
    publishedCampaign(pub, 'c2', [0.3, 0.2, 0.1, 0.65]);
    return { pub, out: join(tmp(), 'pool-x') };
  };
  const opts = (b: { pub: string; out: string }, extra: object = {}) => ({ campaigns: ['c1', 'c2'], kind: 'fighter' as const, size: 8, seed: 5, publicDir: b.pub, outDir: b.out, forbidden: [], now: () => new Date('2026-12-02T00:00:00Z'), ...extra });

  it('冻结 8 个：编号匿名、顺序随机、清单可被 loadPool 校验；manifest 去掉 author；没有 DESIGN.md', () => {
    const b = base();
    const m = buildPool(opts(b));
    expect(m.id).toBe('pool-x');
    expect(m.entries.map(e => e.id)).toEqual(Array.from({ length: 8 }, (_, i) => `practice-0${i + 1}`));
    const pool = loadPool(b.out);
    expect(pool.manifest.entries).toHaveLength(8);
    for (const e of pool.manifest.entries) {
      const d = poolEntryDir(pool, e.id);
      expect(existsSync(join(d, 'out', 'frames.json'))).toBe(true);
      expect(existsSync(join(d, 'out', 'fighter.glb'))).toBe(true);
      expect(existsSync(join(d, 'DESIGN.md'))).toBe(false);
      expect(JSON.parse(readFileSync(join(d, 'manifest.json'), 'utf8')).author).toBeUndefined();
    }
    // 编号顺序与来源顺序无关（洗过牌）：编号 01–08 对应的来源不是 c1-e1…按原顺序
    const origin = m.entries.map(e => e.origin.entryId);
    expect(origin).not.toEqual([...origin].sort());
  });
  it('同样的输入得到同样的池（清单逐字节一致，除了输出目录）', () => {
    const a = base(); const b = base();
    buildPool(opts(a)); buildPool(opts(b, { campaigns: ['c1', 'c2'] }));
    const strip = (o: string) => readFileSync(join(o, 'pool.json'), 'utf8');
    expect(strip(a.out).replace(/pool-x/g, '')).toBe(strip(b.out).replace(/pool-x/g, ''));
  });
  it('池记来源战役的平衡版本（榜单快照没记时按 FROZEN_BALANCE）；来源平衡版本不一致就拒绝', () => {
    expect(buildPool(opts(base())).balance).toBe(FROZEN_BALANCE);
    const pub = publishedCampaign(tmp(), 's2', [0.9, 0.8, 0.7, 0.5, 0.45, 0.4, 0.3, 0.2], { balance: 'bal-0' });
    expect(buildPool({ ...opts({ pub, out: join(tmp(), 'pool-b') }), campaigns: ['s2'] }).balance).toBe('bal-0');
    publishedCampaign(pub, 's3', [0.9, 0.8, 0.7, 0.5, 0.45, 0.4, 0.3, 0.2], { balance: 'bal-3' });
    const out = join(tmp(), 'pool-m');
    expect(() => buildPool({ ...opts({ pub, out }), campaigns: ['s2', 's3'] })).toThrow(/不同平衡版本/);
    expect(existsSync(out)).toBe(false);
  });
  it('输出目录已存在：拒绝（池内容变动 = 新池 id）', () => {
    const b = base();
    buildPool(opts(b));
    expect(() => buildPool(opts(b))).toThrow(/已存在/);
  });
  it('与禁用集合相交（锚点 / 参赛作品）：拒绝，并说出是哪个条目', () => {
    const b = base();
    const probe = join(tmp(), 'probe');
    buildPool(opts(b, { outDir: probe }));
    const taken = dirIdentity('fighter', poolEntryDir(loadPool(probe), 'practice-03'));
    const b2 = { pub: b.pub, out: join(tmp(), 'pool-y') };
    expect(() => buildPool(opts(b2, { forbidden: [{ what: '锚点', ids: new Set([taken]) }] }))).toThrow(/锚点/);
    expect(existsSync(b2.out)).toBe(false);
  });
  it('brain 类型：只冻结 brain.js 与去掉 author 的 manifest', () => {
    const b = base();
    const m = buildPool(opts(b, { kind: 'brain' }));
    const pool = loadPool(b.out);
    const d = poolEntryDir(pool, m.entries[0]!.id);
    expect(existsSync(join(d, 'brain.js'))).toBe(true);
    expect(existsSync(join(d, 'moves.json'))).toBe(false);
    expect(m.entries[0]!.cost).toBeNull();
  });
});

describe('assertDisjoint / forbiddenFromDirs', () => {
  it('池里的条目与某个目录同一性相同就报错', () => {
    const b = { pub: tmp(), out: join(tmp(), 'pool-z') };
    publishedCampaign(b.pub, 'c1', [0.9, 0.5, 0.2]);
    buildPool({ campaigns: ['c1'], kind: 'brain', size: 3, seed: 1, publicDir: b.pub, outDir: b.out, forbidden: [] });
    const pool = loadPool(b.out);
    const clash = join(tmp(), 'w');
    mkdirSync(clash, { recursive: true });
    writeFileSync(join(clash, 'brain.js'), readFileSync(join(poolEntryDir(pool, 'practice-02'), 'brain.js')));
    expect(() => assertDisjoint(pool, [forbiddenFromDirs('brain', '参赛作品', [clash])])).toThrow(/practice-02.*参赛作品/);
    const other = join(tmp(), 'o');
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, 'brain.js'), '// other');
    expect(() => assertDisjoint(pool, [forbiddenFromDirs('brain', '参赛作品', [other])])).not.toThrow();
  });
});

describe('终审修正', () => {
  const cand = (i: number, rate: number): Candidate => ({ campaign: i < 6 ? 'a' : 'b', v: 1, entryId: `e${i}`, rate, rules: 'r', balance: 'bal-2', name: 'n', cost: null, dir: '/x' });
  it('候选得分率全在 0.46–0.96（只写 AI 的真实情形）：三分位分档，选出 8 个、三档都有，且确定', () => {
    const rates = [0.963, 0.852, 0.75, 0.671, 0.616, 0.463, 0.917, 0.815, 0.694, 0.676, 0.657, 0.472];
    const c = rates.map((r, i) => cand(i, r));
    const a = selectEntries(c, 8, 1);
    expect(a).toHaveLength(8);
    expect(new Set(a.map(x => x.tier))).toEqual(new Set(['strong', 'mid', 'weak']));
    expect(selectEntries(c, 8, 1)).toEqual(a);
    // 三分位意义上的强档作品得分率不低于弱档
    const min = (t: string) => Math.min(...a.filter(x => x.tier === t).map(x => x.rate));
    const max = (t: string) => Math.max(...a.filter(x => x.tier === t).map(x => x.rate));
    expect(min('strong')).toBeGreaterThanOrEqual(max('weak'));
  });
  it('池 id（输出目录名）必须合法：大写等会写出读不进的池，先拒绝且不建目录', () => {
    const pub = tmp();
    publishedCampaign(pub, 'c1', [0.9, 0.5, 0.2]);
    const out = join(tmp(), 'Bad Pool');
    expect(() => buildPool({ campaigns: ['c1'], kind: 'brain', size: 3, seed: 1, publicDir: pub, outDir: out, forbidden: [] })).toThrow(/池 id/);
    expect(existsSync(out)).toBe(false);
  });
});

describe('buildPoolFromPicks', () => {
  it('支持混合平衡版本：条目记录各自 balance，混合时省略清单级 balance，且可通过 loadPool 和 assertDisjoint', () => {
    const pub = tmp();
    publishedCampaign(pub, 's2', [0.8, 0.4], { balance: 'bal-2' });
    publishedCampaign(pub, 's3', [0.7, 0.5], { balance: 'bal-3' });
    const picks: PoolPick[] = [
      ...readCandidates('s2', pub),
      ...readCandidates('s3', pub),
    ];
    const out = join(tmp(), 'pool-mix');
    const manifest = buildPoolFromPicks({ picks, kind: 'fighter', seed: 12, outDir: out, forbidden: [] });
    expect(manifest.balance).toBeUndefined();
    expect(manifest.entries).toHaveLength(4);
    expect(new Set(manifest.entries.map(e => e.balance))).toEqual(new Set(['bal-2', 'bal-3']));
    const loaded = loadPool(out);
    expect(loaded.manifest.balance).toBeUndefined();
    expect(() => assertDisjoint(loaded, [])).not.toThrow();

    const clash = poolEntryDir(loaded, loaded.manifest.entries[0]!.id);
    const badOut = join(tmp(), 'pool-bad');
    expect(() => buildPoolFromPicks({
      picks, kind: 'fighter', seed: 12, outDir: badOut,
      forbidden: [{ what: '定制作品', ids: new Set([packHashOf(clash)]) }],
    })).toThrow(/定制作品/);
    expect(existsSync(badOut)).toBe(false);
  });
});
