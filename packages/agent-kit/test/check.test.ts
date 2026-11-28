import { describe, it, expect } from 'vitest';
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validate } from '../src/check';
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
