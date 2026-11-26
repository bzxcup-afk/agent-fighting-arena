import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it, expect } from 'vitest';
import { needsBuild } from '../scripts/freshness';

const tmp = mkdtempSync(join(tmpdir(), 'arena-fresh-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const T0 = new Date('2026-01-01T00:00:00Z');
const T1 = new Date('2026-01-02T00:00:00Z');
const touch = (p: string, t: Date, body = 'x') => { writeFileSync(p, body); utimesSync(p, t, t); };

function fighter(name: string, report: unknown, builtAt = T1) {
  const dir = join(tmp, name);
  const out = join(dir, 'out');
  mkdirSync(out, { recursive: true });
  touch(join(dir, 'build.py'), T0);
  touch(join(dir, 'moves.json'), T0);
  for (const f of ['fighter.glb', 'frames.json', 'anim.json']) touch(join(out, f), builtAt);
  if (report !== undefined) touch(join(out, 'report.json'), builtAt, JSON.stringify(report));
  return dir;
}
const tool = (name: string, t: Date) => { const d = join(tmp, name); mkdirSync(join(d, 'sub'), { recursive: true }); touch(join(d, 'sub', 'a.py'), t); return d; };

describe('needsBuild', () => {
  it('上次构建成功且源文件没变：不重建', () => {
    expect(needsBuild(fighter('fresh', { ok: true }), [tool('kitOld', T0)])).toBe(false);
  });
  it('上次构建失败（report.ok = false）：即使 frames.json 存在也要重建', () => {
    expect(needsBuild(fighter('failed', { ok: false }), [])).toBe(true);
  });
  it('没有 report.json 或内容损坏：重建', () => {
    expect(needsBuild(fighter('noreport', undefined), [])).toBe(true);
    const d = fighter('badreport', { ok: true });
    writeFileSync(join(d, 'out', 'report.json'), '{oops');
    expect(needsBuild(d, [])).toBe(true);
  });
  it('源文件比产物新：重建', () => {
    const d = fighter('edited', { ok: true });
    touch(join(d, 'build.py'), new Date('2026-01-03T00:00:00Z'));
    expect(needsBuild(d, [])).toBe(true);
  });
  it('工具链（blender-kit / bake）目录里任何文件比产物新：重建', () => {
    expect(needsBuild(fighter('toolchain', { ok: true }), [tool('kitNew', new Date('2026-01-03T00:00:00Z'))])).toBe(true);
  });
  it('产物缺文件：重建', () => {
    const d = fighter('partial', { ok: true });
    rmSync(join(d, 'out', 'anim.json'));
    expect(needsBuild(d, [])).toBe(true);
  });
});
