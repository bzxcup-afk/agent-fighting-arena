import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it, expect } from 'vitest';
import { packProjectileSlots, spacingReport } from '../src/spacing';

const slot = (damage: number) => ({ uses: 1, hit: 1, block: 0, whiff: 0, damage });
const round = (frames: number, sum: number, far: number, s0: Record<string, unknown>, s1: Record<string, unknown>) =>
  ({ spacing: { frames, sum, far }, sides: [{ slots: s0 }, { slots: s1 }] });

describe('spacingReport', () => {
  const dirs: string[] = [];
  const makeDir = () => {
    const dir = mkdtempSync(join(tmpdir(), 'spacing-'));
    dirs.push(dir);
    return dir;
  };
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('循环赛有失败场次时拒绝汇总', () => {
    const dir = makeDir();
    writeFileSync(join(dir, 'summary.json'), JSON.stringify({
      works: [{ key: 'a', dir: 'A' }, { key: 'b', dir: 'B' }],
      results: [{ p1: 'a', p2: 'b', replayFile: null, error: 'worker failed' }],
    }));
    expect(() => spacingReport(dir, () => new Set())).toThrow(/worker failed/);
  });

  it('按作品汇总平均距离、>2m 占比、飞行道具伤害占比', () => {
    const dir = makeDir();
    mkdirSync(join(dir, 'matches'));
    const m0 = join(dir, 'matches', '0.json'), m1 = join(dir, 'matches', '1.json');
    writeFileSync(m0, JSON.stringify({ record: { telemetry: [round(10, 15000, 2, { '5SP': slot(50), '5L': slot(50) }, { '5H': slot(100) })] } }));
    const recent = round(10, 15000, 4, { '5H': slot(100) }, { '5L': slot(40) });
    Object.assign(recent.sides[1]!, { style: {
      hops: 1, jumps: 2, airAttacks: 1, normals: 2, midNormals: 1, recoveryCounters: 3, projJumped: 4, pushblocks: 2, rollsBack: 1, rollsFwd: 1, rollPunished: 1,
    } });
    writeFileSync(m1, JSON.stringify({ record: { telemetry: [recent] } }));
    writeFileSync(join(dir, 'summary.json'), JSON.stringify({
      works: [{ key: 'a', dir: 'A' }, { key: 'b', dir: 'B' }],
      results: [{ p1: 'a', p2: 'b', replayFile: m0 }, { p1: 'b', p2: 'a', replayFile: m1 }],
    }));
    const rows = spacingReport(dir, d => new Set(d === 'A' ? ['5SP'] : []));
    const a = rows.find(r => r.key === 'a')!;
    expect(a.avgDist).toBe(1500);        // 两场各 frames=10、sum=15000
    expect(a.farPct).toBe(0.3);          // far 共 6 / 20 帧
    expect(a.projDamagePct).toBe(50 / 140); // a 的总伤害：50 + 50 + 40；其中 5SP 50
    expect(a).toMatchObject({ hopsPerMin: 180, jumpsPerMin: 360, midNormalPct: 0.5, recoveryCounters: 3, projJumped: 4, pushblocks: 2, rolls: 2, rollPunished: 1 });
    expect(rows.find(r => r.key === 'b')).toMatchObject({
      projDamagePct: 0, hopsPerMin: 0, jumpsPerMin: 0, midNormalPct: 0, recoveryCounters: 0, projJumped: 0, pushblocks: 0, rolls: 0, rollPunished: 0,
    });
  });

  it('packProjectileSlots 只读 moves.json，即使角色按当前版本超预算或不完整也不报错', () => {
    const dir = makeDir();
    writeFileSync(join(dir, 'moves.json'), JSON.stringify({
      specVersion: '0.3',
      moves: { '5L': { block: 'strike' }, '5SP': { block: 'projectile' } },
    }));
    expect(packProjectileSlots(dir)).toEqual(new Set(['5SP']));
  });
});
