import { isStandardBody, rigOf, STANDARD_BODY, toBody, validateManifest } from '@arena/spec';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { balanceById, movesFileSchema, validateFighter, validateFx, validateFxMaterials, type FxFile, type MovesFile, type ValidationError, type ValidationReport } from '@arena/spec';
import { animMetaSchema } from './anim';
import { canonicalizeGlbIndices } from './canonical';
import { findBlender, formatExit, KIT_DIR, runBlender } from './blender';
import { glbMaterialNames, readRig } from './gltf';
import { bakeFrames } from './moves';
import { safeQualityHints } from './quality';
import { SKELETON } from './skeleton';
import { checkVisual, limitsFor } from './visual';

export const RUN_BUILD = join(KIT_DIR, 'run_build.py');
/** 每次构建前只清理这些产物，输出目录里的其他文件不动 */
export const ARTIFACTS = ['fighter.glb', 'anim.json', 'frames.json', 'report.json'] as const;

export interface BuildReport {
  ok: boolean;
  errors: ValidationError[];
  validation: ValidationReport | null;
  defaults: string[];
  defaultBody: boolean;
  hints?: string[];
  outDir: string;
}

const tail = (s: string, n: number) => (s.length > n ? '…' + s.slice(-n) : s);

/** 在干净 Blender 中执行 build.py → 导出 → 烘焙 → 校验；结果写入 outDir */
export async function buildFighter(dir: string, opts: { blender?: string; outDir?: string; /** 校验用的平衡版本；缺省为当前生效版本 */ balance?: string } = {}): Promise<BuildReport> {
  const bal = opts.balance ? balanceById(opts.balance) : undefined;
  const fighterDir = resolve(dir);
  const outDir = resolve(opts.outDir ?? join(fighterDir, 'out'));
  const finish = (r: BuildReport): BuildReport => {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'report.json'), JSON.stringify(r, null, 2));
    return r;
  };
  const fail = (errors: ValidationError[]) => finish({ ok: false, errors, validation: null, defaults: [], defaultBody: false, outDir });

  // 输出目录不能是角色目录本身或它的上级目录，否则清理产物时可能波及源码
  const rel = relative(outDir, fighterDir);
  if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) {
    return { ok: false, errors: [{ path: 'outDir', actual: outDir, allowed: '输出目录不能是角色目录本身或它的上级目录' }], validation: null, defaults: [], defaultBody: false, outDir };
  }

  if (!existsSync(join(fighterDir, 'build.py'))) return fail([{ path: 'build.py', actual: undefined, allowed: '角色目录必须包含 build.py' }]);
  if (!existsSync(join(fighterDir, 'moves.json'))) return fail([{ path: 'moves.json', actual: undefined, allowed: '角色目录必须包含 moves.json' }]);
  // 先读 moves.json：坏 JSON 或 Schema 错误不必启动 Blender
  let movesRaw: unknown;
  try {
    movesRaw = JSON.parse(readFileSync(join(fighterDir, 'moves.json'), 'utf8'));
  } catch (e) {
    return fail([{ path: 'moves.json', actual: String(e), allowed: 'moves.json 必须是合法的 JSON' }]);
  }
  const parsed = movesFileSchema.safeParse(movesRaw);
  if (!parsed.success) {
    const errs = validateFighter(movesRaw, { specVersion: '0.3', glbHash: '', moves: {} }, bal).errors.filter(e => e.path.startsWith('moves.json'));
    return fail(errs.length ? errs : [{ path: 'moves.json', actual: undefined, allowed: '不符合角色协议 Schema' }]);
  }

  // 先校验 manifest.json 的体型及骨架设置，再启动 Blender。
  let body = STANDARD_BODY;
  let rigOptions = rigOf(null);
  const manPath = join(fighterDir, 'manifest.json');
  if (existsSync(manPath)) {
    let manRaw: unknown;
    try { manRaw = JSON.parse(readFileSync(manPath, 'utf8')); } catch (e) { return fail([{ path: 'manifest.json', actual: String(e), allowed: 'manifest.json 必须是合法的 JSON' }]); }
    const mr = validateManifest(manRaw);
    if (!mr.ok) return fail(mr.errors);
    body = toBody(mr.manifest!.body);
    rigOptions = rigOf(mr.manifest);
  }

  // fx.json 只影响画面，但写错了同样不能上场；在启动 Blender 之前先校验
  let parsedFx: FxFile | null = null;
  const fxPath = join(fighterDir, 'fx.json');
  if (existsSync(fxPath)) {
    let fxRaw: unknown;
    try { fxRaw = JSON.parse(readFileSync(fxPath, 'utf8')); } catch (e) { return fail([{ path: 'fx.json', actual: String(e), allowed: 'fx.json 必须是合法的 JSON' }]); }
    const fx = validateFx(fxRaw, parsed.data as MovesFile, new Set(SKELETON.bones.filter(b => !b.group || body[b.group]).map(b => b.name)));
    if (!fx.ok) return fail(fx.errors);
    parsedFx = fx.fx;
  }

  const blender = opts.blender ?? findBlender();
  if (!blender) throw new Error('找不到 Blender 4.5：请设置环境变量 ARENA_BLENDER 指向 blender.exe');
  mkdirSync(outDir, { recursive: true });
  for (const f of ARTIFACTS) rmSync(join(outDir, f), { force: true });
  const run = runBlender(blender, ['--python', RUN_BUILD, '--', fighterDir, outDir]);
  if (run.status !== 0 || !run.stdout.includes('ARENA_BUILD_OK')) {
    const diag = [`退出码 ${formatExit(run.status)}`, run.error && `启动错误 ${run.error}`, run.signal && `信号 ${run.signal}`]
      .filter(Boolean).join('；');
    const started = !run.error && run.stdout.includes('Blender ');
    return fail([started
      ? { path: 'build.py', actual: `${diag}
${tail(run.stderr + run.stdout, 2000)}`, allowed: 'build.py 必须能在干净的 Blender 4.5 中无错误执行' }
      : { path: 'blender', actual: `${diag}
${tail(run.stderr + run.stdout, 1000)}`, allowed: 'Blender 4.5 必须能正常启动（检查 ARENA_BLENDER 路径与执行权限）' }]);
  }

  // Blender 之后的任何读取或解析失败，都作为报告里的错误返回，不让进程崩溃
  try {
    // Blender 导出的三角形顺序不确定：规范化后写回，产物才逐字节可复现（见 canonical.ts）
    const glb = canonicalizeGlbIndices(readFileSync(join(outDir, 'fighter.glb')));
    writeFileSync(join(outDir, 'fighter.glb'), glb);
    const metaParsed = animMetaSchema.safeParse(JSON.parse(readFileSync(join(outDir, 'anim.json'), 'utf8')));
    if (!metaParsed.success) return fail([{ path: 'anim.json', actual: metaParsed.error.issues[0]?.message, allowed: 'anim.json 必须由 arena_kit.export 生成' }]);
    const meta = metaParsed.data;
    const rig = await readRig(new Uint8Array(glb));
    const glbHash = createHash('sha256').update(glb).digest('hex');
    const visual = checkVisual(rig, meta, body, { limits: limitsFor(rigOptions.visualProfile), restPose: rigOptions.restPose });
    const fxMatErrors = parsedFx ? validateFxMaterials(parsedFx, glbMaterialNames(rig)) : [];
    const { frames, errors: bakeErrors } = bakeFrames(parsed.data as MovesFile, rig, meta, glbHash);
    if (!isStandardBody(body)) frames.body = body;
    writeFileSync(join(outDir, 'frames.json'), JSON.stringify(frames));
    const validation = validateFighter(movesRaw, frames, bal);
    const errors = [...visual, ...fxMatErrors, ...bakeErrors, ...validation.errors];
    return finish({ ok: errors.length === 0, errors, validation, defaults: meta.defaults, defaultBody: meta.defaultBody, hints: safeQualityHints(rig, meta, parsed.data as MovesFile, frames), outDir });
  } catch (e) {
    return fail([{ path: 'fighter.glb', actual: String(e), allowed: '构建产物必须能被读取和烘焙' }]);
  }
}
