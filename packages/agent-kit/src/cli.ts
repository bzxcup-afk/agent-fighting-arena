import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { writeAcceptanceFiles } from './acceptance';
import { FX_TEMPLATE_STYLES, renderFxTemplatePreview, writeFxTemplateFromMoves, writeFxTemplate } from './fx-templates';
import { KitError } from './errors';
import { serveStdio } from './mcp';
import { runAttempt } from './runner';
import { callTool, closeDefaultSession, type Ctx } from './tools';
import { initWorkspace, Workspace } from './workspace';

const REPO = resolve(import.meta.dirname, '../../..');
const [cmd, ...rest] = process.argv.slice(2);
const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: {
  workspace: { type: 'string' }, n: { type: 'string' }, model: { type: 'string' }, host: { type: 'string' },
  practice: { type: 'string' }, spar: { type: 'string' }, build: { type: 'string' }, hours: { type: 'string' },
  acceptance: { type: 'boolean' }, task: { type: 'string' },
  reset: { type: 'boolean' }, load: { type: 'string' },
  view: { type: 'string' }, action: { type: 'string' }, frame: { type: 'string' },
  move: { type: 'string' },
  style: { type: 'string' },
  moves: { type: 'string' },
  materials: { type: 'string' },
  out: { type: 'string' }, attempt: { type: 'string' }, 'max-turns': { type: 'string' }, effort: { type: 'string' },
} });

const USAGE = `用法:
  pnpm agent init <目录> [--spar N] [--build N] [--hours H] [--practice <池目录>] [--acceptance [--task "题目"]]
  pnpm agent run --host claude|grok --task <文本或@文件> --out <目录> [--attempt N] [--model M] [--effort E] [--max-turns N] [--hours H]
  pnpm agent <spec [分节] | roster | scaffold <id> <名字> | validate <id> | build <id> | spar <id> <对手> [--n N] | submit <id> [--model M --host H] | exec <代码> [--reset] [--load id] | view [--view V] [--action A] [--frame N] | preview <id> [--move M] [--style <thunder|flame|machine|wind>] | fx-template <thunder|flame|machine|wind> --out 文件 [--moves moves.json] | status | mcp> [--workspace 目录]
  （不给 --workspace 时读环境变量 ARENA_WORKSPACE）`;

const MAP: Record<string, (p: string[]) => [string, Record<string, unknown>]> = {
  spec: p => ['arena_get_spec', p[0] ? { section: p[0] } : {}],
  roster: () => ['arena_list_roster', {}],
  scaffold: p => ['arena_scaffold_fighter', { id: p[0], name: p[1] }],
  validate: p => ['arena_validate', { id: p[0] }],
  build: p => ['arena_build', { id: p[0] }],
  spar: p => ['arena_spar', { id: p[0], opponent: p[1], n: values.n === undefined ? 5 : Number(values.n) }],
  submit: p => ['arena_submit', { id: p[0] }],
  exec: p => ['blender_exec', { code: p[0], ...(values.reset ? { reset: true } : {}), ...(values.load ? { load: values.load } : {}) }],
  view: () => ['blender_view', { ...(values.view ? { view: values.view } : {}), ...(values.action ? { action: values.action } : {}), ...(values.frame !== undefined ? { frame: Number(values.frame) } : {}) }],
  preview: p => ['arena_render_preview', { id: p[0], ...(values.move ? { move: values.move } : {}) }],
  status: () => ['arena_status', {}],
};

async function main(): Promise<number> {
  if (cmd === 'fx-template') {
    const style = positionals[0];
    const out = values.out;
    if (!style || !FX_TEMPLATE_STYLES.includes(style as (typeof FX_TEMPLATE_STYLES)[number]) || typeof out !== 'string') { console.error(USAGE); return 2; }
    const templateOptions = typeof values.materials === 'string' ? { materialNames: values.materials.split(',').map(x => x.trim()).filter(Boolean) } : undefined;
    const result = typeof values.moves === 'string'
      ? writeFxTemplateFromMoves(style as (typeof FX_TEMPLATE_STYLES)[number], values.moves, out, templateOptions)
      : writeFxTemplate(style as (typeof FX_TEMPLATE_STYLES)[number], out, undefined, templateOptions);
    console.log(JSON.stringify({ style, path: result.path, bytes: result.bytes, moves: Object.keys(result.fx.moves) }, null, 2));
    return 0;
  }
  if (cmd === 'init') {
    if (!positionals[0]) { console.error(USAGE); return 2; }
    const num = (v: string | undefined) => (v === undefined ? undefined : Number(v));
    const hours = num(values.hours);
    const ws = initWorkspace(positionals[0], { limits: { spar: num(values.spar), build: num(values.build), wallMs: hours === undefined ? undefined : hours * 3_600_000 } as never, ...(values.practice ? { practice: { dir: resolve(values.practice) } } : {}) });
    console.log(JSON.stringify(ws.status(), null, 2));
    console.log(`工作区已创建：${ws.root}`);
    if (values.acceptance) {
      writeAcceptanceFiles(ws.root, REPO, values.task);
      console.log('已写入 .mcp.json、TASK.md、SKILL.md（验收用）');
    }
    return 0;
  }
  if (cmd === 'run') {
    const host = values.host;
    const taskArg = values.task;
    const outRoot = values.out;
    if ((host !== 'claude' && host !== 'grok') || !taskArg || !outRoot) { console.error(USAGE); return 2; }
    const task = taskArg.startsWith('@') ? readFileSync(taskArg.slice(1), 'utf8').trim() : taskArg;
    const attempt = values.attempt !== undefined ? Number(values.attempt) : 1;
    const maxTurns = values['max-turns'] !== undefined ? Number(values['max-turns']) : undefined;
    const wallMs = values.hours !== undefined ? Number(values.hours) * 3_600_000 : undefined;
    const res = await runAttempt({ host, task, outRoot, attempt, model: values.model, effort: values.effort, maxTurns, wallMs });
    console.log(JSON.stringify(res, null, 2));
    return res.status === 'submitted' ? 0 : 1;
  }
  const wsDir = values.workspace ?? process.env.ARENA_WORKSPACE;
  if (!cmd || (cmd !== 'mcp' && !MAP[cmd]) || !wsDir) { console.error(USAGE); return 2; }
  const ctx: Ctx = { ws: Workspace.open(wsDir), repoRoot: REPO, fightersRoot: process.env.ARENA_FIGHTERS_ROOT ?? resolve(REPO, 'fighters') };
  if (cmd === 'mcp') { await serveStdio(ctx); return -1; }
  if (cmd === 'preview' && values.style !== undefined) {
    const style = values.style;
    if (!FX_TEMPLATE_STYLES.includes(style as (typeof FX_TEMPLATE_STYLES)[number]) || !positionals[0]) { console.error(USAGE); return 2; }
    try {
      const r = await renderFxTemplatePreview(ctx.ws, positionals[0], style as (typeof FX_TEMPLATE_STYLES)[number], { move: values.move });
      console.log(JSON.stringify(r, null, 2));
    } finally {
      closeDefaultSession();
    }
    return 0;
  }
  const [tool, args] = MAP[cmd]!(positionals);
  if (cmd === 'submit' && (values.model || values.host)) args.author = { model: values.model ?? '', host: values.host ?? '' };
  try {
    const r = await callTool(ctx, tool, args);
    console.log(JSON.stringify(r, null, 2));
  } finally {
    closeDefaultSession();
  }
  return 0;
}

main().then(code => { if (code >= 0) process.exit(code); }, (e: unknown) => {
  console.error(e instanceof KitError ? `✗ [${e.code}] ${e.message}` : e);
  process.exit(e instanceof KitError ? 1 : 2);
});
