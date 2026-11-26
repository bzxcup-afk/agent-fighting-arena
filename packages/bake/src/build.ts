import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { movesFileSchema, validateFighter, type MovesFile, type ValidationError, type ValidationReport } from '@arena/spec';
import { animMetaSchema } from './anim';
import { findBlender, KIT_DIR, runBlender } from './blender';
import { readRig } from './gltf';
import { bakeFrames } from './moves';
import { checkVisual } from './visual';

export const RUN_BUILD = join(KIT_DIR, 'run_build.py');

export interface BuildReport {
  ok: boolean;
  errors: ValidationError[];
  validation: ValidationReport | null;
  defaults: string[];
  defaultBody: boolean;
  outDir: string;
}

const tail = (s: string, n: number) => (s.length > n ? '…' + s.slice(-n) : s);

/** 在干净 Blender 中执行 build.py → 导出 → 烘焙 → 校验；结果写入 outDir */
export async function buildFighter(dir: string, opts: { blender?: string; outDir?: string } = {}): Promise<BuildReport> {
  const fighterDir = resolve(dir);
  const outDir = resolve(opts.outDir ?? join(fighterDir, 'out'));
  const finish = (r: BuildReport): BuildReport => {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'report.json'), JSON.stringify(r, null, 2));
    return r;
  };
  const fail = (errors: ValidationError[]) => finish({ ok: false, errors, validation: null, defaults: [], defaultBody: false, outDir });

  if (!existsSync(join(fighterDir, 'build.py'))) return fail([{ path: 'build.py', actual: undefined, allowed: '角色目录必须包含 build.py' }]);
  if (!existsSync(join(fighterDir, 'moves.json'))) return fail([{ path: 'moves.json', actual: undefined, allowed: '角色目录必须包含 moves.json' }]);
  const blender = opts.blender ?? findBlender();
  if (!blender) throw new Error('找不到 Blender 4.5：请设置环境变量 ARENA_BLENDER 指向 blender.exe');

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const run = runBlender(blender, ['--python', RUN_BUILD, '--', fighterDir, outDir]);
  if (run.status !== 0 || !run.stdout.includes('ARENA_BUILD_OK')) {
    return fail([{ path: 'build.py', actual: tail(run.stderr + run.stdout, 2000), allowed: 'build.py 必须能在干净的 Blender 4.5 中无错误执行' }]);
  }

  const glb = readFileSync(join(outDir, 'fighter.glb'));
  const meta = animMetaSchema.parse(JSON.parse(readFileSync(join(outDir, 'anim.json'), 'utf8')));
  const movesRaw: unknown = JSON.parse(readFileSync(join(fighterDir, 'moves.json'), 'utf8'));
  const parsed = movesFileSchema.safeParse(movesRaw);
  if (!parsed.success) {
    return fail(validateFighter(movesRaw, { specVersion: '0.3', glbHash: '', moves: {} }).errors.filter(e => e.path.startsWith('moves.json')));
  }

  const rig = await readRig(new Uint8Array(glb));
  const glbHash = createHash('sha256').update(glb).digest('hex');
  const visual = checkVisual(rig, meta);
  const { frames, errors: bakeErrors } = bakeFrames(parsed.data as MovesFile, rig, meta, glbHash);
  writeFileSync(join(outDir, 'frames.json'), JSON.stringify(frames));
  const validation = validateFighter(movesRaw, frames);
  const errors = [...visual, ...bakeErrors, ...validation.errors];
  return finish({ ok: errors.length === 0, errors, validation, defaults: meta.defaults, defaultBody: meta.defaultBody, outDir });
}
