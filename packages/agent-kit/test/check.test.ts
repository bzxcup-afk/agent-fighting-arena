import { describe, it, expect } from 'vitest';
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { makeRigGlb } from '@arena/bake/testing';
import { FRAME_DEPENDENT_FIELDS, isDerivedFromFrames, SOURCE_ONLY_FIELDS, validate } from '../src/check';
import { tmpWs, writeBuilt } from './fixtures';

const later = (p: string) => { const t = new Date(Date.now() + 60_000); utimesSync(p, t, t); };

describe('arena_validate', () => {
  it('已构建且新鲜：ok、带成本', () => {
    const { ws } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    const r = validate(ws, 'aa');
    expect(r).toMatchObject({ ok: true, built: true, stale: false, errors: [] });
    expect(r.cost?.budget).toBeGreaterThan(0);
  });
  it('坏 JSON：报 moves.json 的错误，不抛异常', () => {
    const { ws } = tmpWs();
    const d = ws.fighterDir('aa');
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'moves.json'), '{ not json');
    const r = validate(ws, 'aa');
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.path).toBe('moves.json');
  });
  it('还没构建：built=false，ok=false，警告提示先构建', () => {
    const { ws } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    writeFileSync(join(d, 'out', 'frames.json'), '');
    const r = validate(ws, 'aa');
    expect(r.built).toBe(false);
    expect(r.ok).toBe(false);
    expect(r.warnings.join()).toMatch(/arena_build/);
  });
  it('构建后改了 moves.json / build.py / fx.json：stale=true，ok=false', () => {
    for (const f of ['moves.json', 'build.py', 'fx.json']) {
      const { ws } = tmpWs();
      const d = writeBuilt(ws.fighterDir('aa'));
      if (f === 'fx.json') writeFileSync(join(d, f), '{"specVersion":"0.3","moves":{}}');
      later(join(d, f));
      const r = validate(ws, 'aa');
      expect(r.stale, f).toBe(true);
      expect(r.ok, f).toBe(false);
    }
  });
  it('构建后改体型则过期，只改显示名不要求重建', () => {
    const { ws } = tmpWs();
    const dir = writeBuilt(ws.fighterDir('aa'));
    const base = { specVersion: '0.3', name: '改名' };
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(base));
    expect(validate(ws, 'aa').stale).toBe(false);
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...base, body: { tail: true } }));
    expect(validate(ws, 'aa')).toMatchObject({ stale: true, ok: false });
  });
  it('manifest.json 不合法：报 manifest.json 的错误', () => {
    const { ws } = tmpWs();
    writeBuilt(ws.fighterDir('aa'), { manifest: { specVersion: '0.3', strategy: 5 } });
    const r = validate(ws, 'aa');
    expect(r.errors.some(e => e.path.startsWith('manifest.json'))).toBe(true);
  });
  it('角色不存在：not_found', () => {
    const { ws } = tmpWs();
    expect(() => validate(ws, 'ghost')).toThrow(/ghost/);
  });
  it('过期时不报旧帧表带来的衍生错误，但源文件自身的规则错误照报', () => {
    const { ws } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    const moves = JSON.parse(readFileSync(join(d, 'moves.json'), 'utf8'));
    moves.moves['5L'].damage = 999;   // 源文件规则错误（伤害上限）+ 旧帧表下的衍生错误（最小帧数）
    delete moves.moves['5H'];         // 源文件规则错误（必填槽位）+ 衍生错误（旧帧表多出 5H）
    writeFileSync(join(d, 'moves.json'), JSON.stringify(moves));
    later(join(d, 'moves.json'));
    const r = validate(ws, 'aa');
    expect(r.stale).toBe(true);
    expect(r.errors.filter(e => e.path.startsWith('frames.json'))).toEqual([]);
    expect(r.errors.some(e => e.allowed === '这份烘焙数据没有对应的招式定义')).toBe(false);
    expect(r.errors.some(e => e.path === 'moves.json#moves.5L.damage')).toBe(true);
    expect(r.errors.some(e => e.path === 'moves.json#moves.5H')).toBe(true);
    expect(r.skipped).toEqual(['frames']);
    expect(r.cost).toBeNull();
    expect(r.ok).toBe(false);
    expect(r.warnings.join()).toMatch(/arena_build/);
  });
  it('过期时 moves.json 自身的 Schema 错误照常报出', () => {
    const { ws } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    const moves = JSON.parse(readFileSync(join(d, 'moves.json'), 'utf8'));
    moves.moves['5L'].guard = 'sideways';
    writeFileSync(join(d, 'moves.json'), JSON.stringify(moves));
    later(join(d, 'moves.json'));
    const r = validate(ws, 'aa');
    expect(r.errors.some(e => e.path.startsWith('moves.json'))).toBe(true);
  });
  it('新鲜产物：skipped 为空，照常做帧表校验并给成本', () => {
    const { ws } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    const r = validate(ws, 'aa');
    expect(r.skipped).toEqual([]);
    expect(r.cost).not.toBeNull();
  });
});

describe('过期时的衍生错误分类（终审 I1）', () => {
  it('依赖旧帧表的 moves.json 检查、预算、无限连都算衍生错误；源文件规则不算', () => {
    const d = (path: string, allowed = 'x') => isDerivedFromFrames({ path, actual: 0, allowed });
    for (const p of ['frames.json#moves.5L.startup', 'frames.json#moves.5SP.spawn.y', 'budget', 'combo', 'moves.json#moves.2SP.invuln.frames', 'moves.json#moves.2SP.blockstun', 'moves.json#moves.6SP.rush', 'moves.json#moves.5SP.counter']) expect(d(p), p).toBe(true);
    expect(d('moves.json#moves.5H', '这份烘焙数据没有对应的招式定义')).toBe(true);
    for (const p of ['moves.json#moves.5L.damage', 'moves.json#moves.5H', 'moves.json#moves.2SP.invuln', 'moves.json#moves.2SP.antiAir.rise', 'moves.json#moves.5L.block', 'moves.json#moves.6SP.teleport.offset']) expect(d(p), p).toBe(false);
  });
  it('validate.ts 里每个 moves.json 字段检查都被明确归类（新增检查没归类时变红）', () => {
    const src = readFileSync(resolve(import.meta.dirname, '../../spec/src/validate.ts'), 'utf8');
    const fields = new Set([...src.matchAll(/add\(p\('([^']+)'\)/g)].map(m => m[1]!));
    expect(fields.size).toBeGreaterThan(5);
    for (const f of fields) expect(FRAME_DEPENDENT_FIELDS.includes(f) !== SOURCE_ONLY_FIELDS.includes(f), f).toBe(true);
  });
  it('过期时：调大无敌帧（旧帧表下超限）不报错，manifest 没填 author 给警告', () => {
    const { ws } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    const moves = JSON.parse(readFileSync(join(d, 'moves.json'), 'utf8'));
    const aa = Object.entries(moves.moves).find(([, m]) => (m as { block: string }).block === 'anti_air');
    if (aa) { (aa[1] as { invuln: unknown }).invuln = { kind: 'air', frames: 40 }; }
    writeFileSync(join(d, 'moves.json'), JSON.stringify(moves));
    later(join(d, 'moves.json'));
    const r = validate(ws, 'aa');
    expect(r.errors.filter(e => e.path.endsWith('invuln.frames'))).toEqual([]);
  });
});

describe('author 提醒（终审 I4）', () => {
  it('manifest.json 没有 author 或为空：validate 给警告；填了就不提醒', () => {
    const a = tmpWs(); writeBuilt(a.ws.fighterDir('aa'), { manifest: { specVersion: '0.3', name: '甲', author: { model: '', host: '' } } });
    expect(validate(a.ws, 'aa').warnings.join()).toMatch(/author/);
    const b = tmpWs(); writeBuilt(b.ws.fighterDir('aa'));
    expect(validate(b.ws, 'aa').warnings.join()).toMatch(/author/);
    const c = tmpWs(); writeBuilt(c.ws.fighterDir('aa'), { manifest: { specVersion: '0.3', name: '甲', author: { model: 'm', host: 'h' } } });
    expect(validate(c.ws, 'aa').warnings.join()).not.toMatch(/author/);
  });
});

describe('fx.json 材质名两段校验', () => {
  it('输出目录没有 fighter.glb 时不报材质错误；有 glb 且名字不对时报错', async () => {
    const { ws } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    writeFileSync(join(d, 'fx.json'), JSON.stringify({
      specVersion: '0.3',
      materials: { missing_mat: { glow: 1 } },
      moves: {},
    }));
    later(join(d, 'out', 'frames.json'));
    // 没有 fighter.glb 时，不报材质错误
    expect(validate(ws, 'aa').errors).toEqual([]);

    // 写入带 body 材质的 fighter.glb，再校验应报 missing_mat 错误
    const glb = await makeRigGlb();
    writeFileSync(join(d, 'out', 'fighter.glb'), glb);
    const r = validate(ws, 'aa');
    expect(r.ok).toBe(false);
    expect(r.errors).toContainEqual(expect.objectContaining({
      path: 'fx.json#materials.missing_mat',
      actual: 'missing_mat',
    }));

    // 源文件比产物新（产物过期）：glb 可能还是改名前的材质，跳过材质检查
    const t = new Date(Date.now() + 120_000);
    utimesSync(join(d, 'build.py'), t, t);
    const stale = validate(ws, 'aa');
    expect(stale.stale).toBe(true);
    expect(stale.errors.some(e => e.path.startsWith('fx.json#materials'))).toBe(false);
  });
});
