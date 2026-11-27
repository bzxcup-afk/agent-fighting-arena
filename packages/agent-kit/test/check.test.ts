import { describe, it, expect } from 'vitest';
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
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
});
