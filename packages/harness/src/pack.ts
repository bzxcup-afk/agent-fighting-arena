import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { chooseBrain } from '@arena/ai-runtime';
import { readGenericBrain } from '@arena/ai-runtime/node';
import { compileFighter, compileLegacyFighter, balanceById, strategyDefaults, validateManifest, type CompiledFighter, type Manifest } from '@arena/spec';

export interface BrainRef { name: string; source: string; hash: string; strategy: Record<string, number> }
export interface FighterPack { id: string; dir: string; fighter: CompiledFighter; manifest: Manifest | null; packHash: string; brain: BrainRef }

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export function genericBrain(style = 'balanced'): BrainRef {
  const c = chooseBrain(`generic:${style}`, { source: null, strategy: {} }, readGenericBrain());
  return { ...c, hash: sha(c.source) };
}

/** 角色包的同一性哈希（招式 + 帧表），不做校验：比较作品是否相同时不受平衡版本影响 */
export function packHashOf(dirIn: string): string {
  const dir = resolve(dirIn);
  return sha(readFileSync(join(dir, 'moves.json'), 'utf8') + '\n' + readFileSync(join(dir, 'out', 'frames.json'), 'utf8'));
}

export function loadPack(dirIn: string, opts: { balance?: string; legacy?: boolean; published?: boolean } = {}): FighterPack {
  const dir = resolve(dirIn);
  const id = basename(dir);
  const framesPath = join(opts.published ? dir : join(dir, 'out'), 'frames.json');
  if (!existsSync(framesPath)) throw new Error(`角色 ${id} 没有构建产物：先运行 pnpm fg build ${dirIn}`);
  const movesText = readFileSync(join(dir, 'moves.json'), 'utf8');
  const framesText = readFileSync(framesPath, 'utf8');
  const moves = JSON.parse(movesText);
  const frames = JSON.parse(framesText);
  // legacy：旧赛季作品，按 balance（来源版本，可不给）优先、通不过再试其他版本；结果只记来源版本
  const fighter = opts.legacy
    ? compileLegacyFighter(id, moves, frames, opts.balance)
    : compileFighter(id, moves, frames, opts.balance ? balanceById(opts.balance) : undefined);

  let manifest: Manifest | null = null;
  const mPath = join(dir, 'manifest.json');
  if (existsSync(mPath)) {
    const v = validateManifest(JSON.parse(readFileSync(mPath, 'utf8')));
    if (!v.ok) throw new Error(`角色 ${id} 的清单不合法：\n` + v.errors.map(e => `${e.path}: ${e.allowed}`).join('\n'));
    manifest = v.manifest;
  }

  const bPath = join(dir, 'brain.js');
  const own = { source: existsSync(bPath) ? readFileSync(bPath, 'utf8') : null, strategy: strategyDefaults(manifest) };
  const c = chooseBrain(undefined, own, readGenericBrain());
  const brain: BrainRef = { ...c, hash: sha(c.source) };

  return { id, dir, fighter, manifest, packHash: sha(movesText + '\n' + framesText), brain };
}

/** undefined / 'self' → 角色自带；'generic' / 'generic:<风格>' → 通用 AI；其他 → brain.js 文件路径 */
export function resolveBrain(pack: FighterPack, spec?: string): BrainRef {
  if (spec === undefined || spec === 'self') return pack.brain;
  if (spec === 'generic' || spec.startsWith('generic:')) {
    const c = chooseBrain(spec, { source: null, strategy: {} }, readGenericBrain());
    return { ...c, hash: sha(c.source) };
  }
  const source = readFileSync(spec, 'utf8');
  return { name: basename(spec), source, hash: sha(source), strategy: strategyDefaults(pack.manifest) };
}

export function resolveFighterDirs(
  rec: { p1: { id: string }; p2: { id: string } },
  extra: string[],
  root = process.cwd(),
): [string, string] {
  const find = (id: string) => {
    for (const d of extra) {
      const cand = join(d, id);
      if (existsSync(cand)) return cand;
    }
    return join(root, 'fighters', id);
  };
  return [find(rec.p1.id), find(rec.p2.id)];
}
