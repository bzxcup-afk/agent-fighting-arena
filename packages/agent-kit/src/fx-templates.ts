import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { planShots, renderPreview, type SheetMaker, type ShotSpec, type Shooter } from './preview';
import { fxFileSchema, validateFx, type FxFile, type FramesFile, type MovesFile, type Slot } from '@arena/spec';
import type { Workspace } from './workspace';
import { createFxTemplate, type FxTemplateOptions, type FxTemplateStyle } from './fx-template-data';

export { createFxTemplate, FX_TEMPLATE_INFO, FX_TEMPLATE_STYLES } from './fx-template-data';
export type { FxTemplateInfo, FxTemplateOptions, FxTemplateStyle } from './fx-template-data';

export function writeFxTemplate(style: FxTemplateStyle, outFile: string, input?: MovesFile | readonly Slot[], options?: FxTemplateOptions): { path: string; bytes: number; fx: FxFile } {
  const generated = createFxTemplate(style, input, options);
  let existing: FxFile | null = null;
  if (existsSync(outFile)) {
    let raw: unknown;
    try { raw = JSON.parse(readFileSync(outFile, 'utf8')); } catch (e) { throw new Error(`已有 fx.json 不是合法 JSON，拒绝覆盖：${outFile}（${(e as Error).message}）`); }
    const parsed = fxFileSchema.safeParse(raw);
    if (!parsed.success) throw new Error(`已有 fx.json 未通过 0.3 校验，拒绝覆盖：${outFile}`);
    if (input && !Array.isArray(input)) {
      const checked = validateFx(parsed.data, input as MovesFile);
      if (!checked.ok) throw new Error(`已有 fx.json 与 moves.json 不匹配，拒绝覆盖：${checked.errors.map(e => e.path).join('、')}`);
    }
    existing = parsed.data;
  }
  const fx: FxFile = existing
    ? { ...generated, ...(generated.materials || existing.materials ? { materials: { ...(generated.materials ?? {}), ...(existing.materials ?? {}) } } : {}), moves: { ...generated.moves, ...existing.moves } }
    : generated;
  if (input && 'moves' in input) {
    const checked = validateFx(fx, input);
    if (!checked.ok) throw new Error(checked.errors.map(e => e.path).join('、'));
  } else fxFileSchema.parse(fx);
  const text = JSON.stringify(fx, null, 2) + '\n';
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, text, 'utf8');
  return { path: outFile, bytes: Buffer.byteLength(text), fx };
}

export function writeFxTemplateFromMoves(style: FxTemplateStyle, movesFile: string, outFile: string, options?: FxTemplateOptions): { path: string; bytes: number; fx: FxFile } {
  const moves = JSON.parse(readFileSync(movesFile, 'utf8')) as MovesFile;
  return writeFxTemplate(style, outFile, moves, options);
}

export function planFxTemplatePreview(style: FxTemplateStyle, id: string, frames: FramesFile, input?: MovesFile | readonly Slot[], options?: FxTemplateOptions): { fx: FxFile; shots: ShotSpec[] } {
  const fx = createFxTemplate(style, input, options);
  return { fx, shots: planShots(id, frames, undefined, fx) };
}

/** 在不改写角色源目录的情况下，用临时模板运行现有截图预览器。 */
export async function renderFxTemplatePreview(ws: Workspace, id: string, style: FxTemplateStyle, o: { move?: string; dist?: string; shooter?: Shooter; sheet?: SheetMaker; options?: FxTemplateOptions } = {}): Promise<{ images: string[]; remainingPreviews: number }> {
  const dir = ws.fighterDir(id, { mustExist: true });
  const moves = JSON.parse(readFileSync(join(dir, 'moves.json'), 'utf8')) as MovesFile;
  return renderPreview(ws, id, { ...o, fx: createFxTemplate(style, moves, o.options) });
}
