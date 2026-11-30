import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeTestPack } from '@arena/spec/testing';
import { ACTIVE_BALANCE } from '@arena/spec';
import type { BuildReport } from '@arena/bake';
import { initWorkspace, type Limits, type Workspace } from '../src/workspace';
import { ROSTER } from '../src/roster';

const validation = (): NonNullable<BuildReport['validation']> => ({
  ok: true, errors: [], costs: {}, bodyCost: 0, total: 300, budget: ACTIVE_BALANCE.limits.budget, minFrames: {}, balanceVersion: ACTIVE_BALANCE.version,
});

/** 写一个"已构建"的合成角色：moves.json + build.py + out/frames.json + out/report.json */
export function writeBuilt(dir: string, o: { brain?: string; manifest?: unknown; ok?: boolean } = {}): string {
  mkdirSync(join(dir, 'out'), { recursive: true });
  const { moves, frames } = makeTestPack();
  writeFileSync(join(dir, 'moves.json'), JSON.stringify(moves));
  writeFileSync(join(dir, 'build.py'), '# 合成角色\n');
  writeFileSync(join(dir, 'out', 'frames.json'), JSON.stringify(frames));
  const report: BuildReport = { ok: o.ok ?? true, errors: [], validation: validation(), defaults: [], defaultBody: false, outDir: join(dir, 'out') };
  writeFileSync(join(dir, 'out', 'report.json'), JSON.stringify(report));
  if (o.brain !== undefined) writeFileSync(join(dir, 'brain.js'), o.brain);
  if (o.manifest !== undefined) writeFileSync(join(dir, 'manifest.json'), JSON.stringify(o.manifest));
  return dir;
}

/** 在 root/fighters 下写出 ROSTER 里全部 5 个角色（合成帧表，带 DESIGN.md） */
export function writeRoster(root: string): string {
  const fr = join(root, 'fighters');
  for (const r of ROSTER) {
    const d = writeBuilt(join(fr, r.id));
    writeFileSync(join(d, 'DESIGN.md'), `# ${r.id} 测试角色\n\n${r.style}的合成测试角色。\n`);
  }
  return fr;
}

/** 假构建器：不启动 Blender，把合成帧表写进 outDir */
export const fakeBuilder = async (dir: string, opts: { outDir?: string } = {}): Promise<BuildReport> => {
  const outDir = opts.outDir ?? join(dir, 'out');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'frames.json'), JSON.stringify(makeTestPack().frames));
  const r: BuildReport = { ok: true, errors: [], validation: validation(), defaults: [], defaultBody: true, outDir };
  writeFileSync(join(outDir, 'report.json'), JSON.stringify(r));
  return r;
};

export function tmpWs(o: { limits?: Partial<Limits>; now?: number } = {}): { root: string; ws: Workspace; fightersRoot: string } {
  const root = mkdtempSync(join(tmpdir(), 'agent-kit-'));
  const fightersRoot = writeRoster(join(root, 'repo'));
  const ws = initWorkspace(join(root, 'ws'), o);
  return { root, ws, fightersRoot };
}
