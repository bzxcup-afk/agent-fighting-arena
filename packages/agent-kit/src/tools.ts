import { buildFighter } from '@arena/bake';
import { z } from 'zod';
import { BlenderSession, blenderSpawn, containerSpawn } from './blender-session';
import { blenderExec, blenderView, VIEWS } from './blender-tools';
import { build, type Builder } from './build';
import { validate } from './check';
import { containerBuilder, dockerImageId, ensureDockerImage, IMAGE } from './container';
import { KitError } from './errors';
import { listFiles, readFile, READABLE_EXTRA, writeFile } from './files';
import { renderPreview, type SheetMaker, type Shooter } from './preview';
import { listRoster } from './roster';
import { scaffold } from './scaffold';
import { getSpec, SPEC_SECTIONS } from './spec-sections';
import { MAX_SPAR_PER_CALL, spar } from './spar';
import { ALLOWED_FILES, submit } from './submit';
import type { Workspace } from './workspace';

export interface Ctx {
  ws: Workspace;
  repoRoot: string;
  fightersRoot: string;
  builder?: Builder;
  containerBuilder?: Builder;
  /** 取构建镜像的内容 id；测试注入，缺省调用 docker image inspect */
  imageId?: () => string | null;
  blender?: () => BlenderSession;
  shooter?: Shooter;
  sheet?: SheetMaker;
  dist?: string;
}

function resolveBuilder(c: Ctx, mode: string | undefined): { builder: Builder; kind: 'local' | 'container'; image: string | null; imageId: string | null } {
  if (mode === 'container') {
    return { builder: c.containerBuilder ?? containerBuilder(), kind: 'container', image: IMAGE, imageId: (c.imageId ?? (() => dockerImageId()))() };
  }
  return { builder: c.builder ?? buildFighter, kind: 'local', image: null, imageId: null };
}
export interface ToolDef { name: string; description: string; input: z.ZodRawShape; run(ctx: Ctx, args: any): Promise<unknown> | unknown }

let defaultSess: BlenderSession | null = null;
let defaultSessKey: string | null = null;
function defaultSession(wsRoot: string, container: boolean): BlenderSession {
  const key = container ? `container:${wsRoot}` : 'local';
  if (!defaultSess || defaultSessKey !== key) {
    defaultSess?.close();
    if (container) {
      try { ensureDockerImage(); } catch (e) { throw new KitError('env', (e as Error).message); }
      defaultSess = new BlenderSession(() => containerSpawn(wsRoot));
    } else {
      const spec = blenderSpawn();
      if (!spec) throw new KitError('env', '找不到 Blender 4.5：设置环境变量 ARENA_BLENDER');
      defaultSess = new BlenderSession(spec);
    }
    defaultSessKey = key;
  }
  return defaultSess;
}
export function closeDefaultSession(): void {
  defaultSess?.close();
  defaultSess = null;
  defaultSessKey = null;
}

const id = z.string().describe('角色 id：小写字母开头，2–32 个小写字母、数字或连字符');
export const TOOLS: ToolDef[] = [
  { name: 'arena_get_spec', description: `读取规则与制作说明。不给 section 返回目录；可选分节：${SPEC_SECTIONS.map(s => s.id).join('、')}`,
    input: { section: z.string().optional() }, run: (c, a) => getSpec(c.repoRoot, a.section, c.ws.balance()) },
  { name: 'arena_list_roster', description: '列出陪练（spar-*）、示例角色，以及（配了练习池时）练习对手（practice-NN）：名字、风格 / 概要、成本、体型', input: {}, run: c => listRoster(c.fightersRoot, c.ws.pool()) },
  { name: 'arena_scaffold_fighter', description: '在工作区创建新角色（模板：4 个普通技 + 默认人偶），返回目录', input: { id, name: z.string().describe('角色显示名，最多 32 个字符') },
    run: (c, a) => scaffold(c.ws, a.id, a.name) },
  { name: 'arena_list_files', description: `列出角色目录里的白名单文件（${ALLOWED_FILES.join('、')}）与 ${READABLE_EXTRA.join('、')}`,
    input: { id }, run: (c, a) => listFiles(c.ws, a.id) },
  { name: 'arena_read_file', description: `读取工作区文件（超过 200 KB 截断）：给 id 时读角色文件（${[...ALLOWED_FILES, ...READABLE_EXTRA].join('、')}）；不给 id 时只读 runs/ 下的对练记录（spar-NNN-<对手>.json）`,
    input: { id: id.optional(), path: z.string() }, run: (c, a) => readFile(c.ws, a) },
  { name: 'arena_write_file', description: `写入角色白名单文件（${ALLOWED_FILES.join('、')}，不含子目录，单文件上限 200 KB）`,
    input: { id, path: z.string(), content: z.string() }, run: (c, a) => writeFile(c.ws, a) },
  { name: 'arena_validate', description: '只做校验（不启动 Blender）：Schema、fx、清单，以及与上次构建产物的帧表校验、成本、是否过期', input: { id },
    run: (c, a) => validate(c.ws, a.id) },
  { name: 'arena_build', description: '在干净的 Blender 4.5 里执行 build.py、导出、烘焙、校验。消耗 1 次构建限额（失败也算）；成功时附 qualityHints（不阻断的观感提示：默认动作、关键帧数、锁地脚滑、视觉与判定错位）', input: { id },
    run: (c, a) => build(c.ws, a.id, resolveBuilder(c, process.env.ARENA_BUILD_MODE).builder) },
  { name: 'arena_spar', description: `和陪练、示例角色或练习对手对练 n 场（1–${MAX_SPAR_PER_CALL}，消耗对练限额），轮换左右和起始距离，返回胜负、每局事实、本方招式统计、AI 问题、回放文件，以及 byOpponent（本角色对每个对手的累计战绩）`,
    input: { id, opponent: z.string().describe('对手 id：陪练、示例角色，或 arena_list_roster 里的练习对手编号（practice-NN）'), n: z.number().int().min(1).max(MAX_SPAR_PER_CALL) },
    run: (c, a) => spar(c.ws, a.id, a.opponent, a.n, { fightersRoot: c.fightersRoot }) },
  { name: 'arena_submit', description: '报名（每个工作区只能一次）：检查文件、在干净目录重建与校验、冒烟一场、冻结并返回内容哈希。author 可选；不给时读 manifest.json 的 author，都没有会在结果的 warnings 里提示',
    input: { id, author: z.object({ model: z.string(), host: z.string() }).optional() },
    run: (c, a) => {
      const b = resolveBuilder(c, process.env.ARENA_SUBMIT_MODE);
      return submit(c.ws, a.id, { fightersRoot: c.fightersRoot, builder: b.builder, builderKind: b.kind, image: b.image, imageId: b.imageId, author: a.author });
    } },
  { name: 'blender_exec', description: '在常驻的 Blender 会话里执行 bpy 代码（环境与 build.py 相同：有 kit、bpy 和标准骨架）；reset=true 先清空，load=<角色 id> 先执行该角色的 build.py；所有代码都会留档；会话里的改动不会进入正式构建，试好的代码要写进 build.py',
    input: { code: z.string(), reset: z.boolean().optional(), load: id.optional() },
    run: (c, a) => {
      const container = !c.blender && process.env.ARENA_BLENDER_MODE === 'container';
      return blenderExec({ ws: c.ws, session: c.blender ?? (() => defaultSession(c.ws.root, container)), container }, a);
    } },
  { name: 'blender_view', description: '渲染当前会话的画面（机位 front / side / back / three_quarter，可指定动作和帧；提供 target 骨骼名时对准该骨骼拍近景，distance 为距离，默认 0.8 米），不计次数',
    input: { view: z.enum(VIEWS).optional(), action: z.string().optional(), frame: z.number().int().min(0).optional(), target: z.string().min(1).optional(), distance: z.number().optional() },
    run: (c, a) => {
      const container = !c.blender && process.env.ARENA_BLENDER_MODE === 'container';
      return blenderView({ ws: c.ws, session: c.blender ?? (() => defaultSession(c.ws.root, container)), container }, a);
    } },
  { name: 'arena_render_preview', description: '用对战渲染器截图：不给 move 时出三视图、一张上半身近景和每个招式的第一个生效帧，给 move 时返回一张 3×3 连拍（起手 / 蓄力 / 首生效 / 最远 / 回收…，每格标帧号）；都带判定圆（红 = 攻击，青 = 受击延伸）。MCP 单次最多内联返回 8 张图，超出部分请传 move 参数分批查看。需要先 arena_build；消耗 1 次预览（共 40 次）',
    input: { id, move: z.string().optional() },
    run: (c, a) => renderPreview(c.ws, a.id, { move: a.move, dist: c.dist, shooter: c.shooter, sheet: c.sheet }) },
  { name: 'arena_status', description: '查看已用和剩余的限额（对练、预览、构建、墙钟时间）与报名状态', input: {}, run: c => c.ws.status() },
];

const brief = (r: unknown) => { const s = JSON.stringify(r) ?? ''; return s.length > 300 ? s.slice(0, 300) + '…' : s; };
const sanitizeArgs = (name: string, args: unknown) => {
  if (args && typeof args === 'object') {
    if (name === 'blender_exec' && typeof (args as { code?: unknown }).code === 'string') {
      const code = (args as { code: string }).code;
      if (code.length > 200) return { ...(args as Record<string, unknown>), code: `${code.slice(0, 200)}…（共 ${code.length} 字）` };
    }
    if (name === 'arena_write_file' && typeof (args as { content?: unknown }).content === 'string') {
      const content = (args as { content: string }).content;
      if (content.length > 200) return { ...(args as Record<string, unknown>), content: `${content.slice(0, 200)}…（共 ${content.length} 字）` };
    }
  }
  return args;
};

/** AI 题（只写 AI）里关闭的工具：建角色、构建、Blender、预览 */
export const AI_DISABLED_TOOLS: readonly string[] = ['arena_scaffold_fighter', 'arena_build', 'blender_exec', 'blender_view', 'arena_render_preview'];
const isAi = (ws: Workspace) => ws.state().task?.kind === 'ai';
/** 这个工作区可用的工具 */
export function toolsFor(ws: Workspace): ToolDef[] {
  return isAi(ws) ? TOOLS.filter(t => !AI_DISABLED_TOOLS.includes(t.name)) : TOOLS;
}

export async function callTool(ctx: Ctx, name: string, args: unknown): Promise<unknown> {
  const t = TOOLS.find(x => x.name === name);
  const logArgs = sanitizeArgs(name, args);
  let r: unknown;
  try {
    if (!t) throw new KitError('not_found', `没有工具 ${name}`);
    if (isAi(ctx.ws) && AI_DISABLED_TOOLS.includes(name)) throw new KitError('bad_input', `本题只写 AI：${name} 不可用。角色是公共的，只能写 brain.js、manifest.json（策略旋钮、作者）和 DESIGN.md`);
    const p = z.object(t.input).strict().safeParse(args ?? {});
    if (!p.success) throw new KitError('bad_input', p.error.issues.map(i => `${i.path.join('.') || '参数'}: ${i.message}`).join('；'));
    r = await t.run(ctx, p.data);
  } catch (e) {
    const err = e instanceof KitError ? e : new KitError('env', (e as Error).message);
    ctx.ws.log({ tool: name, args: logArgs, ok: false, result: 'fail', summary: `[${err.code}] ${err.message}` });
    throw err;
  }
  // 成功路径的日志放在 try 之外：日志写入失败按环境错误抛出，但不会再记一条"失败"
  const stale = name === 'arena_validate' && typeof r === 'object' && r !== null && (r as { stale?: unknown }).stale === true;
  const failed = typeof r === 'object' && r !== null && (r as { ok?: unknown }).ok === false;
  const errors = (name === 'arena_build' || name === 'arena_validate') && Array.isArray((r as { errors?: unknown })?.errors) ? { errors: (r as { errors: unknown[] }).errors } : {};
  ctx.ws.log({ tool: name, args: logArgs, ok: true, result: stale ? 'stale' : failed ? 'fail' : 'ok', summary: brief(r), ...errors });
  return r;
}
