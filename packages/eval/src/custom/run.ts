import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { assertImageFresh, runAttempt, submissionHash } from '@arena/agent-kit';
import { loadPack } from '@arena/harness';
import { REPO_ROOT } from '../anchors';
import { assertHostIsolation } from '../campaign';
import { assertPracticeReady } from '../practice-check';
import { engineState } from '../provenance';
import { parseOrder } from './order';
import { CUSTOM_DIR, type CustomMeta } from './registry';
import { BASE_TASK, buildTask } from './task';

export interface RunOrderOpts {
  run?: typeof runAttempt; dryRun?: boolean; customRoot?: string; checkImage?: () => void;
  practiceRoot?: string; anchors?: { id: string; dir: string }[]; opencodeConfigDir?: string; home?: string; now?: () => Date;
}
export type RunOrderResult =
  | { kind: 'dry-run'; task: string; workspace: string }
  | { kind: 'submitted'; dir: string; meta: CustomMeta }
  | { kind: 'failed'; status: string; workspace: string };

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const OUT_FILES = ['frames.json', 'fighter.glb', 'anim.json'];

/** 按需求单造一个定制角色：开跑前检查 → 跑一次尝试 → 报名成功就落盘到 custom/<id>/（失败不写） */
export async function runOrder(file: string, o: RunOrderOpts = {}): Promise<RunOrderResult> {
  if (basename(file).startsWith('_')) throw new Error(`${basename(file)} 是模板，不能直接下单：先用 pnpm custom new <id> 复制一份`);
  const customRoot = o.customRoot ?? CUSTOM_DIR;
  const text = readFileSync(file, 'utf8');
  const order = parseOrder(text);
  const cfgPath = join(customRoot, 'config.json');
  if (!existsSync(cfgPath)) throw new Error(`缺少 ${cfgPath}：写上 {"root": "<仓库之外的运行目录>"}`);
  const { root } = JSON.parse(readFileSync(cfgPath, 'utf8')) as { root: string };
  const dest = join(customRoot, order.id);
  const outRoot = join(root, 'runs', 'custom', order.id);
  if (existsSync(dest)) throw new Error(`定制作品 ${order.id} 已存在（${dest}），不覆盖：换一个 id 重新下单`);
  if (existsSync(outRoot)) throw new Error(`工作区 ${outRoot} 已存在，不覆盖：换一个 id 重新下单`);
  assertHostIsolation(outRoot, [order.host], { opencodeConfigDir: o.opencodeConfigDir, home: o.home });
  const pool = await assertPracticeReady(
    { name: `custom-${order.id}`, practice: order.practice, tasks: [{ id: 'custom', file: '' }] }, [],
    { practiceRoot: o.practiceRoot, anchors: o.anchors, customRoot },
  );
  (o.checkImage ?? (() => assertImageFresh(REPO_ROOT)))();
  const task = buildTask(order, readFileSync(BASE_TASK, 'utf8'));
  const workspace = join(outRoot, `${order.host}-a1`);
  if (o.dryRun) return { kind: 'dry-run', task, workspace };

  let res: Awaited<ReturnType<typeof runAttempt>>;
  try {
    res = await (o.run ?? runAttempt)({
      host: order.host, task, outRoot, attempt: 1, model: order.model, effort: order.effort,
      maxTurns: order.maxTurns, wallMs: Math.round(order.hours * 3_600_000), spar: order.spar,
      ...(pool ? { practice: { dir: pool.dir } } : {}),
    });
  } catch (e) {
    // 宿主没装、启动失败等：工作区可能已经建好，同一个 id 会被“工作区已存在”拦住
    throw new Error(`${(e as Error).message}\n工作区：${outRoot}（查明原因后，删掉这个目录即可用同一个 id 重跑）`);
  }
  const sub = res.submission;
  if (res.status !== 'submitted' || !sub) return { kind: 'failed', status: res.status, workspace: res.workspace };

  const src = join(res.workspace, '.arena', 'submission', sub.id);
  if (submissionHash(sub.files, src, 2) !== sub.hash) throw new Error(`报名目录与报名哈希不一致：${src}（报名后被改过？）不落盘`);
  try {
    mkdirSync(join(dest, 'out'), { recursive: true });
    for (const f of sub.files) cpSync(join(src, f), join(dest, f));
    for (const f of OUT_FILES) cpSync(join(src, 'out', f), join(dest, 'out', f));
    writeFileSync(join(dest, 'order.md'), text);
    const pack = loadPack(dest);
    const meta: CustomMeta = {
      kind: 'custom', id: order.id, name: pack.manifest?.name ?? order.id, fighterId: sub.id,
      host: order.host, model: order.model, ...(order.effort ? { effort: order.effort } : {}),
      orderHash: sha(text), packHash: pack.packHash, submissionHash: sub.hash,
      engine: engineState(REPO_ROOT), imageId: sub.imageId ?? null, manual: res.manual === true,
      usage: res.manual ? null : res.usage, wallMs: res.endedAt - res.startedAt,
      finishedAt: (o.now ?? (() => new Date()))().toISOString(),
    };
    writeFileSync(join(dest, 'custom.json'), JSON.stringify(meta, null, 2) + '\n');
    return { kind: 'submitted', dir: dest, meta };
  } catch (e) {
    rmSync(dest, { recursive: true, force: true });
    throw e;
  }
}
