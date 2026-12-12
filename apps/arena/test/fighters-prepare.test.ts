import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareFighters } from '../scripts/fighters-prepare';

const OLD = new Date('2026-01-01T00:00:00Z');
const NEW = new Date('2026-06-01T00:00:00Z');

/** 角色目录：源文件与产物都是旧时间；artifacts=false 时没有产物 */
function fighter(root: string, id: string, artifacts = true) {
  const d = join(root, id);
  mkdirSync(join(d, 'out'), { recursive: true });
  for (const f of ['build.py', 'moves.json', 'brain.js']) { writeFileSync(join(d, f), f); utimesSync(join(d, f), OLD, OLD); }
  if (artifacts) {
    for (const f of ['fighter.glb', 'frames.json', 'anim.json']) writeFileSync(join(d, 'out', f), f);
    writeFileSync(join(d, 'out', 'report.json'), JSON.stringify({ ok: true }));
    utimesSync(join(d, 'out', 'report.json'), OLD, OLD);
  }
}

/** 工具链目录里有一个比所有产物都新的文件：所有角色都“过期” */
function setup(ids: { id: string; artifacts?: boolean }[]) {
  const base = mkdtempSync(join(tmpdir(), 'prep-'));
  const fightersRoot = join(base, 'fighters');
  for (const f of ids) fighter(fightersRoot, f.id, f.artifacts ?? true);
  const tool = join(base, 'toolchain');
  mkdirSync(tool);
  writeFileSync(join(tool, 'kit.py'), 'x');
  utimesSync(join(tool, 'kit.py'), NEW, NEW);
  const pubDir = join(base, 'public', 'fighters');
  mkdirSync(pubDir, { recursive: true });
  writeFileSync(join(pubDir, 'index.json'), '"旧索引"');
  return { fightersRoot, pubDir, toolchain: [tool] };
}

const index = (pub: string) => JSON.parse(readFileSync(join(pub, 'index.json'), 'utf8')) as { id: string }[];
const quiet = { log: () => {}, warn: () => {}, error: () => {} };

describe('prepareFighters', () => {
  it('没有 Blender：过期角色沿用已有产物并标记 stale，不清空网页目录', async () => {
    const o = setup([{ id: 'aa' }, { id: 'bb' }]);
    const r = await prepareFighters({ ...o, builder: null, ...quiet });
    expect(r.stale).toEqual(['aa', 'bb']);
    expect(r.failed).toEqual([]);
    expect(index(o.pubDir).map(x => x.id)).toEqual(['aa', 'bb']);
    expect(existsSync(join(o.pubDir, 'aa', 'fighter.glb'))).toBe(true);
  });

  it('没有 Blender 且没有产物：只跳过这个角色，其余照常发布', async () => {
    const o = setup([{ id: 'aa' }, { id: 'bb', artifacts: false }]);
    const r = await prepareFighters({ ...o, builder: null, ...quiet });
    expect(r.failed).toEqual(['bb']);
    expect(index(o.pubDir).map(x => x.id)).toEqual(['aa']);
  });

  it('构建器抛异常：记为失败，保留并发布旧产物，不中断后面的角色', async () => {
    const o = setup([{ id: 'aa' }, { id: 'bb', artifacts: false }, { id: 'cc' }]);
    const builder = async (dir: string, outDir: string) => {
      if (!dir.endsWith('cc')) throw new Error('找不到 Blender 4.5');
      for (const f of ['fighter.glb', 'frames.json', 'anim.json']) writeFileSync(join(outDir, f), f);
      return { ok: true, errors: [] };
    };
    const r = await prepareFighters({ ...o, builder, ...quiet });
    expect(r.failed).toEqual(['aa', 'bb']);
    expect(r.kept).toEqual(['aa']);
    expect(index(o.pubDir).map(x => x.id)).toEqual(['aa', 'cc']);
  });

  it('构建失败：先构建到临时目录，旧产物原样保留', async () => {
    const o = setup([{ id: 'aa' }]);
    const builder = async (_dir: string, outDir: string) => {
      writeFileSync(join(outDir, 'fighter.glb'), '坏的');
      return { ok: false, errors: [{ path: 'budget', allowed: '≤ 1000' }] };
    };
    const r = await prepareFighters({ ...o, builder, ...quiet });
    expect(r.kept).toEqual(['aa']);
    expect(readFileSync(join(o.fightersRoot, 'aa', 'out', 'fighter.glb'), 'utf8')).toBe('fighter.glb');
    expect(readFileSync(join(o.pubDir, 'aa', 'fighter.glb'), 'utf8')).toBe('fighter.glb');
    expect(existsSync(join(o.fightersRoot, 'aa', 'out.tmp'))).toBe(false);
  });

  it('构建成功：新产物替换旧产物', async () => {
    const o = setup([{ id: 'aa' }]);
    const builder = async (_dir: string, outDir: string) => {
      for (const f of ['fighter.glb', 'frames.json', 'anim.json']) writeFileSync(join(outDir, f), '新' + f);
      writeFileSync(join(outDir, 'report.json'), JSON.stringify({ ok: true }));
      return { ok: true, errors: [] };
    };
    await prepareFighters({ ...o, builder, ...quiet });
    expect(readFileSync(join(o.fightersRoot, 'aa', 'out', 'fighter.glb'), 'utf8')).toBe('新fighter.glb');
    expect(readFileSync(join(o.pubDir, 'aa', 'frames.json'), 'utf8')).toBe('新frames.json');
  });

  it('有构建器：只重建过期的角色', async () => {
    const o = setup([{ id: 'aa' }]);
    const built: string[] = [];
    const builder = async (dir: string, outDir: string) => {
      built.push(dir);
      for (const f of ['fighter.glb', 'frames.json', 'anim.json']) writeFileSync(join(outDir, f), f);
      return { ok: true, errors: [] };
    };
    const r = await prepareFighters({ ...o, builder, ...quiet });
    expect(built).toHaveLength(1);
    expect(r.stale).toEqual([]);
    expect(r.built).toEqual(['aa']);
  });

  it('--rebuild 却没有 Blender：开工前报错，网页目录原样保留', async () => {
    const o = setup([{ id: 'aa' }]);
    await expect(prepareFighters({ ...o, builder: null, rebuild: true, ...quiet })).rejects.toThrow(/Blender/);
    expect(readFileSync(join(o.pubDir, 'index.json'), 'utf8')).toBe('"旧索引"');
  });
});
