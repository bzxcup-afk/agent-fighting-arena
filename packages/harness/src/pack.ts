import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { GENERIC_STYLES, isGenericStyle } from '@arena/ai-runtime';
import { readGenericBrain } from '@arena/ai-runtime/node';
import { compileFighter, strategyDefaults, validateManifest, type CompiledFighter, type Manifest } from '@arena/spec';

export interface BrainRef { name: string; source: string; hash: string; strategy: Record<string, number> }
export interface FighterPack { id: string; dir: string; fighter: CompiledFighter; manifest: Manifest | null; packHash: string; brain: BrainRef }

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export function genericBrain(style = 'balanced'): BrainRef {
  if (!isGenericStyle(style)) throw new Error(`未知的通用 AI 风格 "${style}"，可选：${Object.keys(GENERIC_STYLES).join('、')}`);
  const source = readGenericBrain();
  return { name: `generic:${style}`, source, hash: sha(source), strategy: { ...GENERIC_STYLES[style] } };
}

export function loadPack(dirIn: string): FighterPack {
  const dir = resolve(dirIn);
  const id = basename(dir);
  const framesPath = join(dir, 'out', 'frames.json');
  if (!existsSync(framesPath)) throw new Error(`角色 ${id} 没有构建产物：先运行 pnpm fg build ${dirIn}`);
  const movesText = readFileSync(join(dir, 'moves.json'), 'utf8');
  const framesText = readFileSync(framesPath, 'utf8');
  const fighter = compileFighter(id, JSON.parse(movesText), JSON.parse(framesText));

  let manifest: Manifest | null = null;
  const mPath = join(dir, 'manifest.json');
  if (existsSync(mPath)) {
    const v = validateManifest(JSON.parse(readFileSync(mPath, 'utf8')));
    if (!v.ok) throw new Error(`角色 ${id} 的清单不合法：\n` + v.errors.map(e => `${e.path}: ${e.allowed}`).join('\n'));
    manifest = v.manifest;
  }

  const bPath = join(dir, 'brain.js');
  let brain: BrainRef;
  if (existsSync(bPath)) {
    const source = readFileSync(bPath, 'utf8');
    brain = { name: 'brain.js', source, hash: sha(source), strategy: strategyDefaults(manifest) };
  } else {
    // 没有自带 AI：用通用 AI；清单里写了策略旋钮（例如陪练角色）就叠加上去
    const g = genericBrain('balanced');
    const custom = strategyDefaults(manifest);
    brain = Object.keys(custom).length ? { ...g, name: 'generic:manifest', strategy: { ...g.strategy, ...custom } } : g;
  }

  return { id, dir, fighter, manifest, packHash: sha(movesText + '\n' + framesText), brain };
}

/** undefined → 角色自带；'generic' / 'generic:<风格>' → 通用 AI；其他 → brain.js 文件路径 */
export function resolveBrain(pack: FighterPack, spec?: string): BrainRef {
  if (spec === undefined) return pack.brain;
  if (spec === 'generic' || spec.startsWith('generic:')) return genericBrain(spec.split(':')[1] ?? 'balanced');
  const source = readFileSync(spec, 'utf8');
  return { name: basename(spec), source, hash: sha(source), strategy: strategyDefaults(pack.manifest) };
}
