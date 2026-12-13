import { describe, expect, it } from 'vitest';
import { BTN, packInput } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import type { Entrant } from '@arena/harness';
import { instrument } from '../src/match-instrument';
import {
  assignPassedTiers,
  CATEGORIES,
  classifyCandidates,
  filterCandidates,
  isOtherNonStdBody,
  isTallShortArm,
  modelFamily,
  selectPoolCandidates,
  type PoolCategory,
} from '../src/pool-select';
import type { ProfiledCandidate } from '../src/pool-worker';

const mkCand = (i: number, overrides: Partial<ProfiledCandidate> = {}): ProfiledCandidate => ({
  key: `s5:c${i}`,
  name: `角色${i}`,
  rank: 10 + i,
  model: `model${(i % 7) + 1}-v1`,
  season: (i % 5) + 1,
  campaign: `s${(i % 5) + 1}`,
  v: 1,
  entryId: `c${i}`,
  base: `/campaigns/s${(i % 5) + 1}/v1/fighters/c${i}/`,
  balance: 'bal-5',
  brain: 'self',
  packHash: `hash-${i}`,
  dir: `/tmp/c${i}`,
  body: { height: 1, arm: 1, leg: 1 },
  cost: { total: 900, budget: 1000 },
  correction: { k: 1, unpaid: 0, changes: [] },
  games: 20,
  wins: 10,
  losses: 10,
  draws: 0,
  rate: 0.5,
  avgDist: 1400,
  fwdPct: 0.25,
  backPct: 0.2,
  guardPct: 0.15,
  projDmgPct: 0.05,
  throwDmgPct: 0.05,
  invDmgPct: 0.05,
  avgComboHits: 1.5,
  maxComboDmg: 250,
  invReactUses: 10,
  invReactHit: 5,
  oppActionInvHitRate: 0.5,
  rounds: 45,
  timeouts: 1,
  timeoutRate: 0.02,
  quietFrames: 100,
  fightFrames: 5000,
  quietPct: 0.02,
  aiIssues: 0,
  ...overrides,
});

describe('match-instrument 新增统计', () => {
  it('统计投技伤害、飞行道具伤害与每次连段的段数', () => {
    const f1 = makeTestFighter('p1');
    const f2 = makeTestFighter('p2');
    const makeEnt = (id: string, def: typeof f1): Entrant => ({
      pack: { id, dir: '/x', fighter: def, manifest: null, packHash: id, brain: { name: 'self', source: '', hash: 'h', strategy: {} } },
    });
    // 近距离 p1 对 p2 投技一次 + 连打，确认 throwDmg 与 comboHits 有记录且逻辑自洽
    const idle = packInput({ dir: 5, buttons: 0 });
    const grab = packInput({ dir: 5, buttons: BTN.G });
    const light = packInput({ dir: 5, buttons: BTN.L });
    const fire = packInput({ dir: 5, buttons: BTN.SP });
    const inputs: [number, number][] = [
      [grab, idle],
      ...Array.from({ length: 70 }, (): [number, number] => [idle, idle]),
      ...Array.from({ length: 30 }, (_, i): [number, number] => [i === 0 ? fire : idle, idle]),
      ...Array.from({ length: 30 }, (_, i): [number, number] => [i === 0 ? light : idle, idle]),
    ];
    const res = instrument([makeEnt('p1', f1), makeEnt('p2', f2)], inputs, 'rules-0.9', 200, ['p1', 'p2']);
    expect(res[0].throwDmg).toBeGreaterThan(0);
    expect(res[0].dmg).toBeGreaterThanOrEqual(res[0].throwDmg);
    expect(res[0].comboHits.length).toBe(res[0].combos.length);
    expect(res[0].comboHits.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(1);
    expect(res[0].projDmg).toBeGreaterThanOrEqual(0);
  });
});

describe('filterCandidates', () => {
  it('逐条按 §5 筛选太不平衡、过强、过弱和异常作品', () => {
    const base = Array.from({ length: 20 }, (_, i) => mkCand(i + 1, { rank: 6 + i, rate: 0.4 + i * 0.02 }));
    base[0] = mkCand(1, { rank: 10, rate: 0.99 }); // 量尺前 5%
    base[1] = mkCand(2, { rank: 3, rate: 0.55 }); // 天梯前 5
    base[2] = mkCand(3, { correction: { k: 0.79, unpaid: 0, changes: [] } });
    base[3] = mkCand(4, { correction: { k: 0.9, unpaid: 5, changes: [] } });
    base[4] = mkCand(5, { oppActionInvHitRate: 0.86 });
    base[5] = mkCand(6, { maxComboDmg: 650 });
    base[6] = mkCand(7, { timeoutRate: 0.35 });
    base[7] = mkCand(8, { quietPct: 0.45 });
    base[8] = mkCand(9, { rate: 0.34 });
    base[9] = mkCand(10, { rank: 105 });
    base[10] = mkCand(11, { aiIssues: 1 });
    base[11] = mkCand(12, { packHash: 'forbidden-pack' });

    const r = filterCandidates(base, { anchorMinRank: 104, forbiddenHashes: new Set(['forbidden-pack']) });
    expect(r.rejected.map(x => x.candidate.key)).toEqual(base.slice(0, 12).map(x => x.key));
    expect(r.passed.map(x => x.key)).toEqual(base.slice(12).map(x => x.key));
  });
});

describe('classifyCandidates', () => {
  it('严格按顺序命中第一条并归类', () => {
    const cands: ProfiledCandidate[] = [
      // 同时满足投技和控距飞行道具 → 优先归为 投技
      mkCand(1, { throwDmgPct: 0.22, projDmgPct: 0.50, avgDist: 2200, fwdPct: 0.1 }),
      // 控距飞行道具（需 avgDist >= P60）
      mkCand(2, { projDmgPct: 0.35, avgDist: 2000, fwdPct: 0.1 }),
      // 防反升龙（invDmgPct >= 0.15 且 fwdPct <= P50）
      mkCand(3, { invDmgPct: 0.20, avgDist: 1400, fwdPct: 0.15 }),
      // 连段（avgComboHits >= P75）
      mkCand(4, { avgComboHits: 4.0, avgDist: 1300, fwdPct: 0.22 }),
      // 压制突进（fwdPct >= P65 且 avgDist <= P40）
      mkCand(5, { fwdPct: 0.55, avgDist: 900, avgComboHits: 1.5 }),
      // 均衡
      mkCand(6, { avgDist: 1500, fwdPct: 0.25, avgComboHits: 1.5 }),
      mkCand(7, { avgDist: 1450, fwdPct: 0.24, avgComboHits: 1.4 }),
      mkCand(8, { avgDist: 1480, fwdPct: 0.26, avgComboHits: 1.6 }),
    ];
    const cats = classifyCandidates(cands);
    expect(cats.get(cands[0]!)).toBe('投技');
    expect(cats.get(cands[1]!)).toBe('控距飞行道具');
    expect(cats.get(cands[2]!)).toBe('防反升龙');
    expect(cats.get(cands[3]!)).toBe('连段');
    expect(cats.get(cands[4]!)).toBe('压制突进');
    expect(cats.get(cands[5]!)).toBe('均衡');
  });
});

describe('selectPoolCandidates', () => {
  const buildBalancedPool = (): ProfiledCandidate[] => {
    const out: ProfiledCandidate[] = [];
    let idx = 1;
    const mk = (model: string, season: number, rate: number, spec: Partial<ProfiledCandidate>) =>
      mkCand(idx++, { model, season, rank: 10 + idx, rate, ...spec });

    // 给每类造上/中/下足量候选，分布不同模型、赛季与体型（含 >3 个非高个短臂体型）
    const catSpecs: [PoolCategory, Partial<ProfiledCandidate>, number[]][] = [
      ['投技', { throwDmgPct: 0.28, avgDist: 1400, fwdPct: 0.22, avgComboHits: 1.2 }, [0.78, 0.72, 0.58, 0.54, 0.40, 0.37]],
      ['控距飞行道具', { projDmgPct: 0.45, avgDist: 2300, fwdPct: 0.14, avgComboHits: 1.1 }, [0.77, 0.71, 0.57, 0.53, 0.39, 0.36]],
      ['防反升龙', { invDmgPct: 0.22, avgDist: 1450, fwdPct: 0.14, avgComboHits: 1.3 }, [0.76, 0.70, 0.56, 0.52, 0.38, 0.36]],
      ['连段', { avgComboHits: 4.5, avgDist: 1350, fwdPct: 0.24 }, [0.75, 0.69, 0.68, 0.55, 0.51, 0.50, 0.49, 0.41, 0.39, 0.37]],
      ['压制突进', { fwdPct: 0.55, avgDist: 900, avgComboHits: 1.4 }, [0.74, 0.67, 0.54, 0.50, 0.40, 0.37]],
      ['均衡', { avgDist: 1500, fwdPct: 0.25, avgComboHits: 1.3 }, [0.73, 0.66, 0.53, 0.49, 0.41, 0.38]],
    ];
    const models = ['gpt-6.2', 'claude-opus-5-5', 'grok-4.6', 'gemini-4', 'kimi-k3', 'glm-5.3', 'deepseek-v4', 'minimax-m4', 'mimo-v2', 'doubao-seed'];
    const bodies = [
      { height: 1.2, arm: 0.9, leg: 1 }, // tall-short-arm
      { height: 0.85, arm: 1.1, leg: 1 }, // other non-std
      { height: 1, arm: 1, leg: 1.15 }, // other non-std
      { height: 1, arm: 1, leg: 1 }, // std
    ];

    for (const [catIdx, [, spec, rates]] of catSpecs.entries()) {
      for (const r of rates) {
        const m = models[(idx + catIdx) % models.length]!;
        const s = ((idx + catIdx) % 5) + 1;
        const b = bodies[(idx + catIdx) % bodies.length]!;
        out.push(mk(m, s, r, { ...spec, body: b }));
      }
    }
    // 加 2 个超高分在 top 5% 里会被过滤
    out.push(mk('step-5', 5, 0.95, { rank: 6, avgComboHits: 1.2, body: { height: 1, arm: 1, leg: 1 } }));
    out.push(mk('hy4', 4, 0.94, { rank: 7, avgComboHits: 1.2, body: { height: 1, arm: 1, leg: 1 } }));
    return out;
  };

  it('确定性选出 12 人、满足全部多样性约束并产生备选与报告', () => {
    const profiles = buildBalancedPool();
    const a = selectPoolCandidates(profiles, { seed: 20261202, anchorMinRank: 104 });
    const b = selectPoolCandidates(profiles, { seed: 20261202, anchorMinRank: 104 });
    expect(a.picks.map(p => p.key)).toEqual(b.picks.map(p => p.key));
    expect(a.picks).toHaveLength(12);

    // 约束验证
    const famCounts = new Map<string, number>();
    const seasonCounts = new Map<number, number>();
    for (const p of a.picks) {
      const f = modelFamily(p.model);
      famCounts.set(f, (famCounts.get(f) ?? 0) + 1);
      if (p.season !== null) seasonCounts.set(p.season, (seasonCounts.get(p.season) ?? 0) + 1);
    }
    expect(Math.max(...famCounts.values())).toBeLessThanOrEqual(2);
    expect(Math.max(...seasonCounts.values())).toBeLessThanOrEqual(3);
    expect(a.picks.filter(p => isTallShortArm(p.body)).length).toBeLessThanOrEqual(3);
    expect(a.picks.filter(p => isOtherNonStdBody(p.body)).length).toBeGreaterThanOrEqual(2);
    expect(isTallShortArm({ height: 1200, arm: 900, leg: 1000 })).toBe(true);
    expect(isOtherNonStdBody({ height: 1000, arm: 1000, leg: 1000 })).toBe(false);
    expect(isOtherNonStdBody({ height: 1050, arm: 1100, leg: 1000 })).toBe(true);

    for (const cat of CATEGORIES) {
      expect(a.picks.filter(p => p.category === cat)).toHaveLength(2);
      expect(a.backups[cat].length).toBeGreaterThan(0);
      expect(a.backups[cat].length).toBeLessThanOrEqual(2);
    }
    expect(a.reportMarkdown).toContain('选人报告');
    expect(a.picksFile.picks).toHaveLength(12);
  });

  it('某类不足时从均衡和压制突进补位并记入报告，筛空时不自动放宽阈值', () => {
    const profiles = buildBalancedPool().filter(p => p.throwDmgPct < 0.20);
    const res = selectPoolCandidates(profiles, { seed: 20261202, anchorMinRank: 104 });
    expect(res.picks).toHaveLength(12);
    expect(res.notes.some(n => n.includes('投技') && n.includes('补位'))).toBe(true);
    expect(res.notes.some(n => n.includes('筛选后为空：投技'))).toBe(true);
    const tierMap = assignPassedTiers(res.filter.passed);
    expect(tierMap.size).toBe(res.filter.passed.length);
  });
});
