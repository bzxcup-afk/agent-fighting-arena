import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CustomEntry } from '../src/duel-roster';

/** 网页按需读取的可选源文件（moves.json 与 out/ 产物总是拷） */
const OPTIONAL = ['manifest.json', 'fx.json', 'brain.js', 'DESIGN.md', 'order.md'];

/** 把 custom/<id>/（冻结产物，不重建）拷到 pubDir/<id>/，写 pubDir/index.json；custom/ 不存在时写空列表 */
export function prepareCustom(customRoot: string, pubDir: string): CustomEntry[] {
  rmSync(pubDir, { recursive: true, force: true });
  mkdirSync(pubDir, { recursive: true });
  const list: CustomEntry[] = [];
  const ids = existsSync(customRoot)
    ? readdirSync(customRoot, { withFileTypes: true }).filter(d => d.isDirectory() && existsSync(join(customRoot, d.name, 'custom.json'))).map(d => d.name).sort()
    : [];
  for (const id of ids) {
    const src = join(customRoot, id), dst = join(pubDir, id);
    const meta = JSON.parse(readFileSync(join(src, 'custom.json'), 'utf8')) as { name: string; host: string; model: string; effort?: string };
    mkdirSync(dst, { recursive: true });
    for (const f of ['fighter.glb', 'frames.json', 'anim.json']) copyFileSync(join(src, 'out', f), join(dst, f));
    copyFileSync(join(src, 'moves.json'), join(dst, 'moves.json'));
    const files = OPTIONAL.filter(f => existsSync(join(src, f)));
    for (const f of files) copyFileSync(join(src, f), join(dst, f));
    list.push({ id, files, name: meta.name, host: meta.host, model: meta.model, ...(meta.effort ? { effort: meta.effort } : {}) });
  }
  writeFileSync(join(pubDir, 'index.json'), JSON.stringify(list));
  return list;
}
