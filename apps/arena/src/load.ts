import { compileFighter, strategyDefaults, validateFx, validateManifest, type CompiledFighter, type FxFile, type Manifest, type MovesFile } from '@arena/spec';
import { sha256Hex } from '@arena/render';

export interface FighterEntry { id: string; files: string[] }
export interface LoadedFighter {
  id: string; name: string; label: string; def: CompiledFighter; packHash: string;
  manifest: Manifest | null; brainSource: string | null; fx: FxFile | null; glbUrl: string;
}

async function text(url: string): Promise<string> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`读取 ${url} 失败：HTTP ${r.status}`);
  return r.text();
}

export async function fighterIndex(): Promise<FighterEntry[]> {
  const raw = await text('/fighters/index.json').catch(() => { throw new Error('没有找到角色产物。请先运行：pnpm arena:prepare'); });
  const list = JSON.parse(raw) as FighterEntry[];
  if (!Array.isArray(list) || !list.length || typeof list[0] !== 'object') throw new Error('角色列表为空或是旧格式。请重新运行：pnpm arena:prepare');
  return list;
}

export async function loadFighter(e: FighterEntry): Promise<LoadedFighter> {
  const base = `/fighters/${encodeURIComponent(e.id)}/`;
  const has = (f: string) => e.files.includes(f);
  try {
    const [movesText, framesText] = await Promise.all([text(base + 'moves.json'), text(base + 'frames.json')]);
    const moves = JSON.parse(movesText) as MovesFile;
    const def = compileFighter(e.id, moves, JSON.parse(framesText));
    let manifest: Manifest | null = null;
    if (has('manifest.json')) {
      const v = validateManifest(JSON.parse(await text(base + 'manifest.json')));
      if (!v.ok) throw new Error('清单不合法：\n' + v.errors.map(x => `${x.path}: ${x.allowed}`).join('\n'));
      manifest = v.manifest;
    }
    let fx: FxFile | null = null;
    if (has('fx.json')) {
      const v = validateFx(JSON.parse(await text(base + 'fx.json')), moves);
      if (!v.ok) throw new Error('特效不合法：\n' + v.errors.map(x => `${x.path}: ${x.allowed}`).join('\n'));
      fx = v.fx;
    }
    const brainSource = has('brain.js') ? await text(base + 'brain.js') : null;
    const author = manifest?.author ? ` · ${manifest.author.model} / ${manifest.author.host}` : '';
    return {
      id: e.id, name: manifest?.name ?? e.id, label: `${e.id}${author}`, def,
      packHash: await sha256Hex(movesText + '\n' + framesText),
      manifest, brainSource, fx, glbUrl: base + 'fighter.glb',
    };
  } catch (err) {
    throw new Error(`角色 ${e.id} 加载失败：\n${(err as Error).message}`);
  }
}

export const ownStrategy = (f: LoadedFighter) => strategyDefaults(f.manifest);
