import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describeBody, entryHash, isPracticeId, loadPool, loadPoolBrain, poolEntryDir, poolHash, practiceEntries, summarizeMoves, verifyPoolEntry } from '../src/practice';
import { writePool } from './fixtures';

const tmp = () => mkdtempSync(join(tmpdir(), 'pool-'));

describe('练习池：编号与哈希', () => {
  it('只有 practice-NN 是池编号', () => {
    expect(['practice-01', 'practice-12', 'practice-100'].every(isPracticeId)).toBe(true);
    expect(['practice-1', 'practice-aa', 'spar-zoner', 'xpractice-01', 'practice-01x'].some(isPracticeId)).toBe(false);
  });
  it('条目哈希只看池里的文件：改 brain.js 就变，加 build.py / DESIGN.md 不变', () => {
    const dir = writePool(join(tmp(), 'p'), { n: 1 });
    const d = join(dir, 'practice-01');
    const h = entryHash('fighter', d);
    writeFileSync(join(d, 'DESIGN.md'), '# 泄漏\n');
    writeFileSync(join(d, 'build.py'), '# changed\n');
    expect(entryHash('fighter', d)).toBe(h);
    writeFileSync(join(d, 'brain.js'), '// changed');
    expect(entryHash('fighter', d)).not.toBe(h);
  });
  it('池哈希与条目顺序无关，但随内容和类型变化', () => {
    const a = loadPool(writePool(join(tmp(), 'a'), { n: 3 })).manifest;
    const rev = { kind: a.kind, entries: [...a.entries].reverse() };
    expect(poolHash(rev)).toBe(poolHash(a));
    expect(poolHash({ ...a, entries: a.entries.slice(1) })).not.toBe(poolHash(a));
    expect(poolHash({ ...a, kind: 'brain' })).not.toBe(poolHash(a));
  });
});

describe('loadPool', () => {
  it('读出清单并给出池哈希', () => {
    const dir = writePool(join(tmp(), 'p'), { n: 4 });
    const p = loadPool(dir);
    expect(p.manifest.entries).toHaveLength(4);
    expect(p.hash).toBe(poolHash(p.manifest));
    expect(poolEntryDir(p, 'practice-02')).toBe(join(dir, 'practice-02'));
  });
  it('条目文件被改：verify 时报错并指出是哪个条目；verify:false 时放过，单条核对仍然报错', () => {
    const dir = writePool(join(tmp(), 'p'), { n: 2 });
    writeFileSync(join(dir, 'practice-02', 'brain.js'), '// tampered');
    expect(() => loadPool(dir)).toThrow(/practice-02/);
    const p = loadPool(dir, { verify: false });
    expect(() => verifyPoolEntry(p, 'practice-01')).not.toThrow();
    expect(() => verifyPoolEntry(p, 'practice-02')).toThrow(/practice-02/);
  });
  it('条目目录被删：报错', () => {
    const dir = writePool(join(tmp(), 'p'), { n: 2 });
    rmSync(join(dir, 'practice-01'), { recursive: true });
    expect(() => loadPool(dir)).toThrow(/practice-01/);
  });
  it('清单不合法（缺字段、编号重复、非 practice 编号、多余字段）：报错', () => {
    const dir = writePool(join(tmp(), 'p'), { n: 2 });
    const f = join(dir, 'pool.json');
    const m = JSON.parse(readFileSync(f, 'utf8'));
    const bad = (x: unknown) => { writeFileSync(f, JSON.stringify(x)); expect(() => loadPool(dir)).toThrow(); };
    bad({ ...m, entries: [m.entries[0], m.entries[0]] });
    bad({ ...m, entries: [{ ...m.entries[0], id: 'spar-zoner' }] });
    bad({ ...m, entries: [] });
    bad({ ...m, extra: 1 });
    bad({ ...m, kind: 'nope' });
  });
  it('不是池目录：报错', () => {
    expect(() => loadPool(tmp())).toThrow(/pool\.json/);
  });
});

describe('招式概要与体型描述', () => {
  const mv = (block: string, extra: object = {}) => ({ block, guard: 'mid', knockdown: 'none', ...extra });
  it('按固定顺序列出特征，没有特征就说只有普通攻击', () => {
    expect(summarizeMoves({ moves: { '5L': mv('strike'), '5SP': mv('projectile'), '2L': mv('strike', { guard: 'low' }), '6SP': mv('command_grab') } })).toBe('含飞行道具、指令投、下段攻击');
    expect(summarizeMoves({ moves: { '5L': mv('strike'), '2SP': mv('anti_air'), super: mv('rush') } })).toBe('含对空技、突进技');
    expect(summarizeMoves({ moves: { '5L': mv('strike'), '5H': mv('strike') } })).toBe('只有普通攻击');
  });
  it('体型：缺省按标准 1.00，带翅膀 / 尾巴时注明', () => {
    expect(describeBody(undefined)).toBe('标准体型');
    expect(describeBody({ height: 1.1, arm: 0.95 })).toBe('身高 1.10 · 手臂 0.95 · 腿长 1.00');
    expect(describeBody({ wings: true, tail: true })).toBe('标准体型，带翅膀、尾巴');
  });
});

describe('practiceEntries / loadPoolBrain', () => {
  it('fighter 池：编号、名字、成本、体型、概要，不含 author 和来源', () => {
    const p = loadPool(writePool(join(tmp(), 'p'), { n: 2 }));
    const r = practiceEntries(p);
    expect(r.map(x => x.id)).toEqual(['practice-01', 'practice-02']);
    expect(r[0]).toMatchObject({ role: 'practice', name: '对手1', built: true, cost: { total: 301, budget: 1000 } });
    expect(r[0]!.body).toBe('身高 1.10 · 手臂 1.00 · 腿长 1.00，带翅膀');
    const text = JSON.stringify(r);
    expect(text).not.toContain('orig-campaign');
    expect(text).not.toContain('orig-entry');
    expect(text).not.toContain('SECRET-SOURCE');
  });
  it('brain 池：名字就是编号，没有成本和体型；loadPoolBrain 返回 BrainRef', () => {
    const p = loadPool(writePool(join(tmp(), 'p'), { kind: 'brain', n: 1 }));
    const r = practiceEntries(p)[0]!;
    expect(r).toMatchObject({ id: 'practice-01', name: 'practice-01', cost: null, body: null });
    expect(JSON.stringify(r)).not.toContain('SECRET-SOURCE');
    const b = loadPoolBrain(poolEntryDir(p, 'practice-01'), 'practice-01');
    expect(b.name).toBe('practice-01');
    expect(b.source).toContain('SECRET-SOURCE-1');
    expect(b.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(b.strategy).toEqual({});
  });
});

describe('终审修正：池清单字段进哈希、roster 逐条核对', () => {
  it('cost / tier / origin 改了，池哈希就变（尝试中途改清单会被 Workspace.pool() 发现）', () => {
    const m = loadPool(writePool(join(tmp(), 'p'), { n: 2 })).manifest;
    const h = poolHash(m);
    expect(poolHash({ ...m, entries: [{ ...m.entries[0]!, cost: { total: 999, budget: 1000 } }, m.entries[1]!] })).not.toBe(h);
    expect(poolHash({ ...m, entries: [{ ...m.entries[0]!, tier: 'weak' }, m.entries[1]!] })).not.toBe(h);
    expect(poolHash({ ...m, entries: [{ ...m.entries[0]!, origin: { ...m.entries[0]!.origin, rate: 0.9 } }, m.entries[1]!] })).not.toBe(h);
  });
  it('practiceEntries 读条目前核对哈希：条目 manifest 被改（改名）就报错，不显示新名字', () => {
    const dir = writePool(join(tmp(), 'p'), { n: 1 });
    const p = loadPool(dir, { verify: false });
    writeFileSync(join(dir, 'practice-01', 'manifest.json'), JSON.stringify({ specVersion: '0.3', name: '被改过' }));
    expect(() => practiceEntries(p)).toThrow(/practice-01/);
  });
  it('条目可选 balance：没有时哈希不变，有条目 balance 时纳入池哈希', () => {
    const dir = writePool(join(tmp(), 'p'), { n: 2 });
    const m = loadPool(dir).manifest;
    const h0 = poolHash(m);
    const copyWithoutUndefined = { ...m, entries: m.entries.map(e => ({ ...e })) };
    expect(poolHash(copyWithoutUndefined)).toBe(h0);
    const withBal = { ...m, entries: [{ ...m.entries[0]!, balance: 'bal-4' }, m.entries[1]!] };
    expect(poolHash(withBal)).not.toBe(h0);
    writeFileSync(join(dir, 'pool.json'), JSON.stringify(withBal));
    expect(loadPool(dir).manifest.entries[0]!.balance).toBe('bal-4');
  });
});
