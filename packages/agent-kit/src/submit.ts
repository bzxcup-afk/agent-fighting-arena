import { isStandardBody, rigOf, toBody, validateManifest, type Manifest } from '@arena/spec';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildFighter } from '@arena/bake';
import { loadPack, runBrainMatch } from '@arena/harness';
import type { Builder } from './build';
import { filledAuthor, type Cost } from './check';
import { KitError } from './errors';
import { ROSTER_BALANCE, rosterDir } from './roster';
import { AI_FIGHTER_ID, LOCKED_FILES, type AiTask, type Workspace } from './workspace';
import { designLogWarning } from './design-log';

export const ALLOWED_FILES = ['build.py', 'moves.json', 'fx.json', 'manifest.json', 'brain.js', 'DESIGN.md'];
export interface Submission {
  id: string; hash: string; at: number; files: string[]; cost: Cost | null; defaultBody: boolean; defaults: string[];
  smoke: { timeouts: number; errors: number; invalid: number; firstProblem: string | null };
  author: { model: string; host: string } | null; dir: string;
  /** 不阻止报名的提醒，例如没有填写 author */
  warnings: string[];
  /** 哈希口径：2 = 源文件 + 完整 frames.json（其中的 glbHash 覆盖 GLB 字节）；没有该字段的旧记录为 1 */
  hashVersion?: 1 | 2;
  builder?: 'local' | 'container';
  image?: string | null;
  /** 构建镜像的内容 id（容器构建时记录）；旧记录与本地构建没有 */
  imageId?: string | null;
  /** 题型：造角色（缺省）或只写 AI */
  kind?: 'fighter' | 'ai';
}

const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('hex');

/**
 * 报名内容哈希。
 * - 版本 2（当前）：源文件 + out/frames.json 原文件。构建产物逐字节确定（bake 规范化了 GLB 索引），glbHash 也就可复现。
 * - 版本 1（P2a / P2b 的旧记录）：frames.json 去掉 glbHash 再取哈希——当时 GLB 不是逐字节确定的。
 */
export function submissionHash(files: string[], dir: string, version: 1 | 2): string {
  const framesPath = join(dir, 'out', 'frames.json');
  let frames: string | Buffer = readFileSync(framesPath);
  if (version === 1) {
    const f = JSON.parse(frames.toString('utf8')) as Record<string, unknown>;
    delete f.glbHash;
    frames = JSON.stringify(f);
  }
  const parts = [...files].sort().map(f => `${f}\n${sha(readFileSync(join(dir, f)))}\n`).join('') + `out/frames.json\n${sha(frames)}\n`;
  return sha(parts);
}

// 进程内守卫：并行的 arena_submit 在第一个 await 之前就要被挡住，否则两个调用都会通过 submitted 检查并同时重建同一目录
const inFlight = new Set<string>();

export async function submit(ws: Workspace, id: string, o: { fightersRoot: string; builder?: Builder; builderKind?: 'local' | 'container'; image?: string | null; imageId?: string | null; author?: { model: string; host: string } }): Promise<Submission> {
  if (ws.state().submitted) throw new KitError('submitted', `这个工作区已经报过名（${ws.state().submitted!.id}），不能再报`);
  if (ws.status().remainingMs <= 0) throw new KitError('quota', '已超过墙钟时间，不能再报名');
  if (inFlight.has(ws.root)) throw new KitError('submitted', '正在报名，请等上一次报名调用返回');
  inFlight.add(ws.root);
  const task = ws.state().task;
  try { return await (task?.kind === 'ai' ? doSubmitAi(ws, id, task, o) : doSubmit(ws, id, o)); } finally { inFlight.delete(ws.root); }
}

function requireStandardProfile(manifest: Manifest | null): void {
  if (rigOf(manifest).visualProfile !== 'standard') {
    throw new KitError('bad_input', 'showcase 视觉档位只给定制角色用：正式报名要删掉 manifest.json 里的 visualProfile 和 restPose');
  }
}

async function doSubmit(ws: Workspace, id: string, o: { fightersRoot: string; builder?: Builder; builderKind?: 'local' | 'container'; image?: string | null; imageId?: string | null; author?: { model: string; host: string } }): Promise<Submission> {
  const dir = ws.fighterDir(id, { mustExist: true });
  const entries = readdirSync(dir, { withFileTypes: true });
  const extra = entries.filter(e => !(e.isDirectory() && e.name === 'out') && !(e.isFile() && ALLOWED_FILES.includes(e.name))).map(e => e.name + (e.isDirectory() ? '/' : ''));
  if (extra.length) throw new KitError('bad_input', `角色目录里有协议之外的文件，请删除：${extra.join('、')}（允许：${ALLOWED_FILES.join('、')}，以及构建产物目录 out/）`);
  const files = entries.filter(e => e.isFile()).map(e => e.name).sort();
  for (const need of ['build.py', 'moves.json']) if (!files.includes(need)) throw new KitError('bad_input', `缺少 ${need}`);

  if (files.includes('manifest.json')) {
    let raw: unknown = null;
    try { raw = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')); } catch { /* 坏 JSON 交给构建报错 */ }
    const m = raw === null ? null : validateManifest(raw);
    if (m?.ok) requireStandardProfile(m.manifest);
  }

  // 组织方重建：拷到干净目录（不带 out/），在那里构建、校验
  const clean = join(ws.root, '.arena', 'submission', id);
  rmSync(clean, { recursive: true, force: true });
  mkdirSync(clean, { recursive: true });
  for (const f of files) copyFileSync(join(dir, f), join(clean, f));
  const r = await (o.builder ?? buildFighter)(clean, { balance: ws.balance().version });
  if (!r.ok) {
    throw new KitError('build_failed', '报名重建失败：\n' + r.errors.map(e => `${e.path}: ${JSON.stringify(e.actual)}（允许：${e.allowed}）`).join('\n'));
  }

  const pack = loadPack(clean, { balance: ws.balance().version });
  const spar = loadPack(rosterDir(o.fightersRoot, 'spar-pressure'), { balance: ROSTER_BALANCE });
  const rec = await runBrainMatch({ p1: { pack }, p2: { pack: spar }, seed: 1, rules: ws.rules() });
  if (rec.result.initErrors[0]) throw new KitError('bad_input', `brain.js 的 init 出错：${rec.result.initErrors[0]}`);
  const st = rec.stats[0];

  const v = r.validation;
  // 作者：调用参数优先，其次 manifest.json 的 author；都没填就提醒
  const author = filledAuthor(o.author) ?? filledAuthor(pack.manifest?.author);
  const warnings = author ? [] : ['没有填写 author（模型与宿主）：在 manifest.json 的 author 里写明 model 和 host，或报名时传 author 参数'];
  const log = designLogWarning(clean);
  if (log) warnings.push(log);
  const sub: Submission = {
    id, hash: submissionHash(files, clean, 2), hashVersion: 2, at: Date.now(), files,
    cost: v ? { total: v.total, budget: v.budget, costs: v.costs as Record<string, number> } : null,
    defaultBody: r.defaultBody, defaults: r.defaults,
    smoke: { timeouts: st.timeouts, errors: st.errors, invalid: st.invalid, firstProblem: st.firstProblem ?? null },
    author, dir: clean, warnings,
    builder: o.builderKind ?? 'local', image: o.image ?? null, imageId: o.imageId ?? null,
  };
  const s = ws.state();
  s.submitted = sub;
  ws.save(s);
  writeFileSync(join(ws.root, '.arena', 'submission.json'), JSON.stringify(sub, null, 2));
  return sub;
}

/** AI 题报名：角色文件一律取公共角色原件（不信任工作区副本），只取工作区的 brain.js / manifest.json / DESIGN.md；不重建 */
async function doSubmitAi(ws: Workspace, id: string, task: AiTask, o: { fightersRoot: string; author?: { model: string; host: string } }): Promise<Submission> {
  if (id !== AI_FIGHTER_ID) throw new KitError('bad_input', `本题只有一个角色：用 id "${AI_FIGHTER_ID}" 报名`);
  const dir = ws.fighterDir(id, { mustExist: true });
  if (!existsSync(join(dir, 'brain.js'))) throw new KitError('bad_input', '还没有 brain.js：本题只写 AI，先写好 brain.js 再报名');
  const manifestPath = join(dir, 'manifest.json');
  if (existsSync(manifestPath)) {
    let raw: unknown;
    try { raw = JSON.parse(readFileSync(manifestPath, 'utf8')); }
    catch { throw new KitError('bad_input', 'manifest.json 必须是合法的 JSON'); }
    const report = validateManifest(raw);
    if (!report.ok) throw new KitError('bad_input', report.errors.map(e => e.path + ' ' + e.allowed).join('；'));
    requireStandardProfile(report.manifest);
    if (!isStandardBody(toBody(report.manifest?.body))) {
      throw new KitError('bad_input', '本题角色是公共的：manifest.json 里不能改体型（body）。删掉 body 或把它改回标准值再报名');
    }
  }
  const src = join(o.fightersRoot, task.fighter);
  const clean = join(ws.root, '.arena', 'submission', id);
  rmSync(clean, { recursive: true, force: true });
  mkdirSync(clean, { recursive: true });
  for (const f of LOCKED_FILES) if (existsSync(join(src, f))) copyFileSync(join(src, f), join(clean, f));
  cpSync(join(src, 'out'), join(clean, 'out'), { recursive: true });
  for (const f of ['brain.js', 'manifest.json', 'DESIGN.md']) if (existsSync(join(dir, f))) copyFileSync(join(dir, f), join(clean, f));
  const files = readdirSync(clean, { withFileTypes: true }).filter(e => e.isFile()).map(e => e.name).sort();

  const pack = loadPack(clean, { balance: ROSTER_BALANCE });
  const spar = loadPack(rosterDir(o.fightersRoot, 'spar-pressure'), { balance: ROSTER_BALANCE });
  const rec = await runBrainMatch({ p1: { pack }, p2: { pack: spar }, seed: 1, rules: ws.rules() });
  if (rec.result.initErrors[0]) throw new KitError('bad_input', `brain.js 的 init 出错：${rec.result.initErrors[0]}`);
  const st = rec.stats[0];
  const author = filledAuthor(o.author) ?? filledAuthor(pack.manifest?.author);
  const sub: Submission = {
    id, hash: submissionHash(files, clean, 2), hashVersion: 2, at: Date.now(), files,
    cost: null, defaultBody: false, defaults: [],
    smoke: { timeouts: st.timeouts, errors: st.errors, invalid: st.invalid, firstProblem: st.firstProblem ?? null },
    author, dir: clean,
    warnings: [...(author ? [] : ['没有填写 author（模型与宿主）：在 manifest.json 的 author 里写明 model 和 host，或报名时传 author 参数']), ...[designLogWarning(clean)].filter((w): w is string => !!w)],
    builder: 'local', image: null, imageId: null, kind: 'ai',
  };
  const s = ws.state();
  s.submitted = sub;
  ws.save(s);
  writeFileSync(join(ws.root, '.arena', 'submission.json'), JSON.stringify(sub, null, 2));
  return sub;
}
