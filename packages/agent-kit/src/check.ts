import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { bodyFileSchema, movesFileSchema, STANDARD_BODY, toBody, validateFighter, validateFx, validateFxMaterials, validateManifest, type FxFile, type MovesFile } from '@arena/spec';
import { glbMaterialNamesFromBytes } from '@arena/bake/gltf';
import SKEL from '@arena/blender-kit/skeleton.json';
import type { Workspace } from './workspace';
import { designLogWarning } from './design-log';

export interface Issue { path: string; actual: unknown; allowed: string; hint?: string }
export interface Cost { total: number; budget: number; costs: Record<string, number> }
/** skipped：本次跳过的检查；产物过期时为 ['frames']（帧表相关的衍生错误和成本不报） */
export interface CheckResult { id: string; ok: boolean; built: boolean; stale: boolean; errors: Issue[]; warnings: string[]; cost: Cost | null; skipped: string[] }

/**
 * packages/spec/src/validate.ts 里按 moves.json 字段报的检查，分成两类（test/check.test.ts 扫描源码，保证每一项都归了类）：
 * - 依赖帧表：invuln.frames ≤ 前摇(+2)、rush 区间 ≤ 前摇+生效、counter 窗口 ≤ 前摇
 * - 只看源文件：其余各项
 */
export const FRAME_DEPENDENT_FIELDS = ['invuln.frames', 'rush', 'counter', 'blockstun'];
export const SOURCE_ONLY_FIELDS = ['block', 'guard', 'damage', 'cancel', 'invuln', 'attackParts', 'teleport.offset', 'antiAir.rise', 'projectile.speed'];

/** 依赖构建产物（帧表）的错误：frames.json 下的、预算、无限连、"烘焙数据没有对应的招式定义"，以及上面三类依赖帧表的字段检查 */
export const isDerivedFromFrames = (e: Issue) =>
  e.path.startsWith('frames.json') || e.path === 'budget' || e.path === 'combo'
  || e.allowed === '这份烘焙数据没有对应的招式定义'
  || FRAME_DEPENDENT_FIELDS.some(f => /^moves\.json#moves\.[^.]+\.(.+)$/.exec(e.path)?.[1] === f);

/** model 和 host 去掉空白后都非空才算填写 */
export const filledAuthor = (a: { model?: string; host?: string } | null | undefined) =>
  a && a.model?.trim() && a.host?.trim() ? { model: a.model.trim(), host: a.host.trim() } : null;
const AUTHOR_WARNING = 'manifest.json 的 author（模型与宿主）还没填写：报名前写上 { "model": …, "host": … }';

const SOURCES = ['build.py', 'moves.json', 'fx.json'];
const mtime = (p: string) => (existsSync(p) ? statSync(p).mtimeMs : 0);

function readReport(dir: string): { ok: boolean; defaultBody?: boolean; defaults?: string[] } | null {
  try { return JSON.parse(readFileSync(join(dir, 'out', 'report.json'), 'utf8')); } catch { return null; }
}

/** 产物存在、上次构建成功、且比所有源文件都新 */
export function isFresh(dir: string): boolean {
  const frames = join(dir, 'out', 'frames.json');
  if (!existsSync(frames) || statSync(frames).size === 0 || !readReport(dir)?.ok) return false;
  const t = mtime(frames);
  if (!SOURCES.every(f => mtime(join(dir, f)) <= t)) return false;
  try {
    const manifestPath = join(dir, 'manifest.json');
    const manifest = existsSync(manifestPath) ? validateManifest(JSON.parse(readFileSync(manifestPath, 'utf8'))) : null;
    if (manifest && !manifest.ok) return false;
    const current = toBody(manifest?.manifest?.body);
    const baked = bodyFileSchema.optional().parse(JSON.parse(readFileSync(frames, 'utf8')).body) ?? STANDARD_BODY;
    return current.height === baked.height && current.arm === baked.arm && current.leg === baked.leg
      && current.wings === baked.wings && current.tail === baked.tail;
  } catch {
    return false;
  }
}

export function validate(ws: Workspace, id: string): CheckResult {
  const dir = ws.fighterDir(id, { mustExist: true });
  const errors: Issue[] = [];
  const warnings: string[] = [];
  const res = (o: Partial<CheckResult>): CheckResult => {
    const r = { id, ok: false, built: false, stale: false, errors, warnings, cost: null, skipped: [] as string[], ...o };
    return { ...r, ok: r.errors.length === 0 && r.built && !r.stale };
  };

  let movesRaw: unknown;
  try { movesRaw = JSON.parse(readFileSync(join(dir, 'moves.json'), 'utf8')); }
  catch (e) { errors.push({ path: 'moves.json', actual: String(e), allowed: 'moves.json 必须存在且是合法的 JSON' }); return res({}); }
  const parsed = movesFileSchema.safeParse(movesRaw);
  if (!parsed.success) {
    const es = validateFighter(movesRaw, { specVersion: '0.3', glbHash: '', moves: {} }, ws.balance()).errors.filter(e => e.path.startsWith('moves.json'));
    errors.push(...(es.length ? es : [{ path: 'moves.json', actual: undefined, allowed: '不符合角色协议 Schema' }]));
    return res({});
  }
  let body = STANDARD_BODY;
  if (existsSync(join(dir, 'manifest.json'))) {
    try {
      const m = validateManifest(JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')));
      if (!m.ok) errors.push(...m.errors.map(e => ({ ...e, path: e.path.startsWith('manifest.json') ? e.path : `manifest.json.${e.path}` })));
      else {
        body = toBody(m.manifest?.body);
        if (!filledAuthor(m.manifest?.author)) warnings.push(AUTHOR_WARNING);
      }
    } catch (e) { errors.push({ path: 'manifest.json', actual: String(e), allowed: 'manifest.json 必须是合法的 JSON' }); }
  } else warnings.push(AUTHOR_WARNING);
  const log = designLogWarning(dir);
  if (log) warnings.push(log);

  let parsedFx: FxFile | null = null;
  if (existsSync(join(dir, 'fx.json'))) {
    try {
      const fx = validateFx(JSON.parse(readFileSync(join(dir, 'fx.json'), 'utf8')), parsed.data as MovesFile, new Set((SKEL as { bones: { name: string; group?: 'wings' | 'tail' }[] }).bones.filter(b => !b.group || body[b.group]).map(b => b.name)));
      if (!fx.ok) errors.push(...fx.errors);
      else parsedFx = fx.fx;
    } catch (e) { errors.push({ path: 'fx.json', actual: String(e), allowed: 'fx.json 必须是合法的 JSON' }); }
  }

  const framesPath = join(dir, 'out', 'frames.json');
  let frames: unknown = null;
  try { frames = JSON.parse(readFileSync(framesPath, 'utf8')); } catch { /* 没构建 */ }
  if (!frames) { warnings.push('还没有构建产物：先调用 arena_build'); return res({}); }
  const stale = !isFresh(dir);
  const v = validateFighter(movesRaw, frames as never, ws.balance());
  if (stale) {
    // 旧产物和新招式对不上：帧表相关的错误只是衍生错误，不报；源文件自身的规则错误照报
    errors.push(...v.errors.filter(e => !isDerivedFromFrames(e)));
    warnings.push('构建产物已过期（源文件比产物新，或上次构建失败）：重新调用 arena_build。帧表相关的检查和成本已跳过——旧产物和新招式对不上，报出来的只会是衍生错误');
    return res({ built: true, stale, skipped: ['frames'] });
  }
  errors.push(...v.errors);
  // 第二段：fx.json 引用的材质名要在 fighter.glb 里。只查新鲜产物——过期的 glb 可能还是改名前的材质
  if (parsedFx && existsSync(join(dir, 'out', 'fighter.glb'))) {
    try {
      const names = glbMaterialNamesFromBytes(new Uint8Array(readFileSync(join(dir, 'out', 'fighter.glb'))));
      errors.push(...validateFxMaterials(parsedFx, names));
    } catch { /* fighter.glb 损坏时由帧表/产物检查兜底 */ }
  }
  const rep = readReport(dir);
  if (rep?.defaultBody) warnings.push('没有自制外形，使用了默认人偶（不进美术榜）');
  if (rep?.defaults?.length) warnings.push(`使用了默认通用动作：${rep.defaults.join(', ')}`);
  return res({ built: true, stale, cost: { total: v.total, budget: v.budget, costs: v.costs as Record<string, number> } });
}
