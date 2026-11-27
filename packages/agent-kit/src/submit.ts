import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildFighter } from '@arena/bake';
import { loadPack, runBrainMatch } from '@arena/harness';
import type { Builder } from './build';
import type { Cost } from './check';
import { KitError } from './errors';
import { rosterDir } from './roster';
import type { Workspace } from './workspace';

export const ALLOWED_FILES = ['build.py', 'moves.json', 'fx.json', 'manifest.json', 'brain.js', 'DESIGN.md'];
export interface Submission {
  id: string; hash: string; at: number; files: string[]; cost: Cost | null; defaultBody: boolean; defaults: string[];
  smoke: { timeouts: number; errors: number; invalid: number; firstProblem: string | null };
  author: { model: string; host: string } | null; dir: string;
}

const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('hex');
// GLB 导出不是逐字节确定的（见 p2a 计划的 ledger）；和 P0 烘焙的确定性测试一样，哈希里去掉 glbHash
function framesForHash(path: string): string {
  const f = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  delete f.glbHash;
  return JSON.stringify(f);
}

export async function submit(ws: Workspace, id: string, o: { fightersRoot: string; builder?: Builder; author?: { model: string; host: string } }): Promise<Submission> {
  if (ws.state().submitted) throw new KitError('submitted', `这个工作区已经报过名（${ws.state().submitted!.id}），不能再报`);
  const dir = ws.fighterDir(id, { mustExist: true });
  const entries = readdirSync(dir, { withFileTypes: true });
  const extra = entries.filter(e => !(e.isDirectory() && e.name === 'out') && !(e.isFile() && ALLOWED_FILES.includes(e.name))).map(e => e.name + (e.isDirectory() ? '/' : ''));
  if (extra.length) throw new KitError('bad_input', `角色目录里有协议之外的文件，请删除：${extra.join('、')}（允许：${ALLOWED_FILES.join('、')}，以及构建产物目录 out/）`);
  const files = entries.filter(e => e.isFile()).map(e => e.name).sort();
  for (const need of ['build.py', 'moves.json']) if (!files.includes(need)) throw new KitError('bad_input', `缺少 ${need}`);

  // 组织方重建：拷到干净目录（不带 out/），在那里构建、校验
  const clean = join(ws.root, '.arena', 'submission', id);
  rmSync(clean, { recursive: true, force: true });
  mkdirSync(clean, { recursive: true });
  for (const f of files) copyFileSync(join(dir, f), join(clean, f));
  const r = await (o.builder ?? buildFighter)(clean);
  if (!r.ok) {
    throw new KitError('build_failed', '报名重建失败：\n' + r.errors.map(e => `${e.path}: ${JSON.stringify(e.actual)}（允许：${e.allowed}）`).join('\n'));
  }

  const pack = loadPack(clean);
  const spar = loadPack(rosterDir(o.fightersRoot, 'spar-pressure'));
  const rec = await runBrainMatch({ p1: { pack }, p2: { pack: spar }, seed: 1 });
  if (rec.result.initErrors[0]) throw new KitError('bad_input', `brain.js 的 init 出错：${rec.result.initErrors[0]}`);
  const st = rec.stats[0];

  const parts = files.map(f => `${f}\n${sha(readFileSync(join(clean, f)))}\n`).join('') + `out/frames.json\n${sha(framesForHash(join(clean, 'out', 'frames.json')))}\n`;
  const v = r.validation;
  const sub: Submission = {
    id, hash: sha(parts), at: Date.now(), files,
    cost: v ? { total: v.total, budget: v.budget, costs: v.costs as Record<string, number> } : null,
    defaultBody: r.defaultBody, defaults: r.defaults,
    smoke: { timeouts: st.timeouts, errors: st.errors, invalid: st.invalid, firstProblem: st.firstProblem ?? null },
    author: o.author ?? null, dir: clean,
  };
  const s = ws.state();
  s.submitted = sub;
  ws.save(s);
  writeFileSync(join(ws.root, '.arena', 'submission.json'), JSON.stringify(sub, null, 2));
  return sub;
}
