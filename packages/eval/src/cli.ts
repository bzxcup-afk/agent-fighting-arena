import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { MatchSummary } from '@arena/harness';
import { ensureAnchorsBuilt, REPO_ROOT } from './anchors';
import { poolHash } from '@arena/agent-kit';
import { buildPool, forbiddenFromDirs, POOL_SEED } from './practice';
import { loadCampaign, practiceId } from './campaign-config';
import { campaignDir, planCampaign, runCampaign, type AttemptRow } from './campaign';
import { reportMarkdown } from './report';
import { engineState } from './provenance';
import { publishCampaign } from './publish';
import { artScores, CRITERIA, CRITERION_LABEL, parseVotes, type ArtResult, type Criterion, type VotesFile } from './art';
import { DEFAULT_SCORING, overallScores } from './overall';
import { blindWorks, latestBoard, prepareBlind } from './blind';
import { collectMetrics, summarizeMetrics } from './expr-metrics';
import { modelScores, subScores, workScores, type Pricing } from './score';
import { listCustom } from './custom/registry';
import { assertTournamentMode, collectWorks, runTournament, type Work } from './tournament';

const USAGE = `用法：
  pnpm eval campaign <配置文件> [--dry-run] [--only <参赛 id>]
  pnpm eval tournament <配置文件> [--mode own|generic] [--repeats 3] [--workers 6]
  pnpm eval score <配置文件>
  pnpm eval publish <配置文件> [--out apps/arena/public]
  pnpm eval blind <配置文件> [--out apps/arena/public]
  pnpm eval pool build <战役[,战役…]> --kind fighter|brain --out eval/practice/<池 id> [--size 8] [--seed N] [--public apps/arena/public]
  pnpm eval art <配置文件> [--votes eval/art/<名>.json] [--out apps/arena/public]
  pnpm eval metrics <配置文件>（表现力自动指标：默认动作、判定错位、脚滑、花费；结果写进战役目录 metrics.json / metrics.md）`;

/** 自助法：2000 次，固定种子 */
export const BOOTSTRAP_ITERATIONS = 2000;
export const BOOTSTRAP_SEED = 20261128;

/** 与 arena_spar 相同的两个起始距离 */
export const TOURNAMENT_START_XS = [1500, 2500];
export const TOURNAMENT_SEED = 1;

const [cmd, ...rest] = process.argv.slice(2);
const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: {
  'dry-run': { type: 'boolean' }, only: { type: 'string' },
  mode: { type: 'string', default: 'own' }, repeats: { type: 'string', default: '3' }, workers: { type: 'string', default: '6' }, out: { type: 'string' }, votes: { type: 'string' },
  kind: { type: 'string' }, size: { type: 'string', default: '8' }, seed: { type: 'string' }, public: { type: 'string' },
} });

const table = (rows: AttemptRow[]) => rows.map(r => `  ${r.contestant}  ${r.task}  a${r.attempt}  ${r.status}`).join('\n');
const posInt = (s: string, name: string) => {
  const n = Number(s);
  if (!Number.isInteger(n) || n < 0) throw new Error(`--${name} 必须是非负整数：${s}`);
  return n;
};

async function main(): Promise<number> {
  const file = positionals[0];
  if (cmd === 'pool' && positionals[0] === 'build') {
    const camps = positionals[1]?.split(',').filter(Boolean);
    if (!camps?.length || !values.out || (values.kind !== 'fighter' && values.kind !== 'brain')) throw new Error('用法：pnpm eval pool build <战役[,战役…]> --kind fighter|brain --out eval/practice/<池 id> [--size 8] [--seed N]');
    const kind = values.kind;
    const publicDir = resolve(REPO_ROOT, values.public ?? 'apps/arena/public');
    // 禁用集合：锚点（造角色池）；已提交的参赛作品由开跑前 / 发布时再查
    const anchors = kind === 'fighter' ? await ensureAnchorsBuilt() : [];
    const customs = listCustom().map(c => c.dir);
    const m = buildPool({
      campaigns: camps, kind, size: posInt(values.size, 'size'), seed: values.seed === undefined ? POOL_SEED : posInt(values.seed, 'seed'),
      publicDir, outDir: resolve(REPO_ROOT, values.out), forbidden: kind === 'fighter' ? [forbiddenFromDirs('fighter', '赛季锚点', anchors.map(a => a.dir)), ...(customs.length ? [forbiddenFromDirs('fighter', '定制作品', customs)] : [])] : [],
    });
    console.log(`练习池 ${m.id}（${m.kind}）：${m.entries.length} 个条目，哈希 ${poolHash(m).slice(0, 12)}\n${m.entries.map(e => `  ${e.id}  ${e.tier}  来自 ${e.origin.campaign}/${e.origin.entryId}（得分率 ${e.origin.rate.toFixed(3)}）`).join('\n')}`);
    return 0;
  }
  if (cmd === 'campaign' && file) {
    const cfg = loadCampaign(file);
    const rows = await runCampaign(cfg, { dryRun: values['dry-run'], only: values.only });
    console.log(`${values['dry-run'] ? '计划（未运行）' : '结果'}：${cfg.name}，共 ${rows.length} 次尝试\n${table(rows)}`);
    return 0;
  }
  if (cmd === 'tournament' && file) {
    const mode = values.mode;
    if (mode !== 'own' && mode !== 'generic') throw new Error(`--mode 只能是 own 或 generic：${mode}`);
    const repeats = posInt(values.repeats, 'repeats');
    if (repeats < 1) throw new Error('--repeats 至少为 1');
    const cfg = loadCampaign(file);
    assertTournamentMode(cfg, mode);
    const works = await collectWorks(cfg);
    const outDir = join(campaignDir(cfg), `tournament-${mode}`);
    const { results } = await runTournament(works, { mode, repeats, startXs: TOURNAMENT_START_XS, seed: TOURNAMENT_SEED, workers: posInt(values.workers, 'workers'), outDir, engine: engineState(REPO_ROOT) });
    console.log(`循环赛（${mode}）：${works.length} 件作品，${results.length} 场，结果写在 ${join(outDir, 'summary.json')}`);
    return 0;
  }
  if (cmd === 'metrics' && file) {
    const cfg = loadCampaign(file);
    const { works, skipped } = await collectMetrics(planCampaign(cfg));
    const dir = campaignDir(cfg);
    mkdirSync(dir, { recursive: true });
    const md = summarizeMetrics(works) + (skipped.length ? `\n未计入：${skipped.map(s => `${s.workspace}（${s.reason}）`).join('；')}\n` : '');
    writeFileSync(join(dir, 'metrics.json'), JSON.stringify({ works, skipped }, null, 2) + '\n');
    writeFileSync(join(dir, 'metrics.md'), md);
    console.log(`${md}\n写在 ${join(dir, 'metrics.md')} 与 metrics.json`);
    return 0;
  }
  if (cmd === 'score' && file) {
    const cfg = loadCampaign(file);
    const dir = campaignDir(cfg);
    const summary = (mode: string) => {
      const f = join(dir, `tournament-${mode}`, 'summary.json');
      return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as { works: Work[]; results: MatchSummary[] }) : null;
    };
    const own = summary('own');
    if (!own) throw new Error(`还没有自带 AI 循环赛结果，先运行 pnpm eval tournament ${file}`);
    const bad = own.results.filter(r => r.error !== null).length;
    if (bad) throw new Error(`循环赛结果里有 ${bad} 场出错（STOP-B），不出分`);
    const generic = summary('generic');
    const pricingFile = join(REPO_ROOT, 'eval', 'pricing.json');
    const pricing = existsSync(pricingFile) ? (JSON.parse(readFileSync(pricingFile, 'utf8')) as Pricing) : undefined;
    const rows = planCampaign(cfg);
    const models = modelScores(own.works, own.results, { iterations: BOOTSTRAP_ITERATIONS, seed: BOOTSTRAP_SEED, contestants: cfg.contestants.map(c => c.id) });
    const works = workScores(own.works, own.results);
    const sub = subScores(rows, cfg, { pricing });
    writeFileSync(join(dir, 'score.json'), JSON.stringify({ models, works, sub, generic: generic ? workScores(generic.works, generic.results) : null }, null, 2) + '\n');
    writeFileSync(join(dir, 'report.md'), reportMarkdown({
      name: cfg.name, works: own.works, own: own.results, generic: generic?.results ?? null, models, sub, pricingSource: pricing ? 'eval/pricing.json' : null, practice: practiceId(cfg),
    }));
    console.log(`评分写在 ${join(dir, 'report.md')} 与 score.json`);
    return 0;
  }
  if (cmd === 'publish' && file) {
    const cfg = loadCampaign(file);
    const pricingFile = join(REPO_ROOT, 'eval', 'pricing.json');
    const pricing = existsSync(pricingFile) ? (JSON.parse(readFileSync(pricingFile, 'utf8')) as Pricing) : undefined;
    const publicDir = values.out ?? join(REPO_ROOT, 'apps', 'arena', 'public');
    const { board, v, status } = await publishCampaign(cfg, {
      publicDir, ledgerDir: join(REPO_ROOT, 'eval', 'results'), pricing, pricingSource: pricing ? 'eval/pricing.json' : null,
      iterations: BOOTSTRAP_ITERATIONS, seed: BOOTSTRAP_SEED, publisher: engineState(REPO_ROOT),
    });
    const what = status === 'new' ? `新版本 v${v}（已追加到 eval/results/${cfg.name}.json，记得提交）`
      : status === 'regenerated' ? `按账本重新生成 v${v}（赛果 id 与账本一致）`
      : `赛果没有变化，仍是 v${v}`;
    console.log(`已发布 ${cfg.name}：${what}
${board.works.length} 件作品，${board.matches.own.length} 场自带 AI 回放${board.matches.generic ? `、${board.matches.generic.length} 场通用 AI 回放` : ''}，赛果 id ${board.snapshot.id.slice(0, 12)}
打开 http://127.0.0.1:5190/?mode=board&campaign=${encodeURIComponent(cfg.name)}&v=${v}`);
    return 0;
  }
  if (cmd === 'blind' && file) {
    const cfg = loadCampaign(file);
    const publicDir = values.out ?? join(REPO_ROOT, 'apps', 'arena', 'public');
    const r = prepareBlind(publicDir, cfg.name);
    console.log(`盲评集：${cfg.name} v${r.v}，${r.entries.length} 件作品${r.excluded.length ? `；不参加：${r.excluded.map(e => `${e.key}（${e.reason}）`).join('、')}` : ''}
打开 http://127.0.0.1:5190/?mode=blind&campaign=${encodeURIComponent(cfg.name)}`);
    return 0;
  }
  if (cmd === 'art' && file) {
    const cfg = loadCampaign(file);
    const publicDir = values.out ?? join(REPO_ROOT, 'apps', 'arena', 'public');
    const votesFile = values.votes ?? join(REPO_ROOT, 'eval', 'art', `${cfg.name}.json`);
    let votes: VotesFile = { version: 2, campaign: cfg.name, votes: [] };
    if (existsSync(votesFile)) votes = parseVotes(JSON.parse(readFileSync(votesFile, 'utf8')));
    else console.warn(`没有投票文件 ${votesFile}：盲评各项记为“待评”，只算战斗分。在盲评页导出投票后放到这里再重跑`);
    if (votes.campaign !== cfg.name) throw new Error(`投票文件属于战役 ${votes.campaign}，不是 ${cfg.name}`);
    const { v, board } = latestBoard(publicDir, cfg.name);
    const { picked, excluded } = blindWorks(board);
    const works = picked.map(p => ({ alias: p.alias, key: p.work.key, name: p.work.name, contestant: p.work.contestant }));
    const samples = Object.fromEntries(CRITERIA.map(c => [c, [] as Map<string, number>[]])) as Record<Criterion, Map<string, number>[]>;
    const criteria = artScores(works, votes.votes, { iterations: BOOTSTRAP_ITERATIONS, seed: BOOTSTRAP_SEED, onSample: (c, k, r) => { samples[c][k] = r; } });
    const overall = overallScores({
      works: board.works, matches: board.matches.own,
      contestants: cfg.contestants.map(c => ({ id: c.id, name: c.effort ? `${c.model} (${c.effort})` : c.model })),
      art: { criteria, samples, aliasOf: new Map(picked.map(p => [p.work.key, p.alias])) },
      scoring: cfg.scoring ?? DEFAULT_SCORING, iterations: BOOTSTRAP_ITERATIONS, seed: BOOTSTRAP_SEED,
    });
    const result: ArtResult = { version: 2, campaign: cfg.name, boardVersion: v, votes: votes.votes.length, rater: 'single', criteria, excluded, overall };
    writeFileSync(join(publicDir, 'campaigns', cfg.name, 'art.json'), JSON.stringify(result));
    const line = (w: ArtResult['criteria']['looks']['works'][number]) => `  ${w.rating.toFixed(0).padStart(5)}  ${w.ci ? `[${w.ci[0].toFixed(0)}–${w.ci[1].toFixed(0)}]` : '未被比较'}  ${w.wins}胜${w.losses}负${w.ties}平  ${w.name}（${w.key}）`;
    const f = (x: number | null) => (x === null ? ' 待评' : x.toFixed(1).padStart(5));
    console.log(`美术盲评：${cfg.name}（v${v}），${votes.votes.length} 票，单人评审
${CRITERIA.map(c => `${CRITERION_LABEL[c]}：\n${criteria[c].works.map(line).join('\n')}`).join('\n')}
总评（总分 / 战斗 / 外形 / 动作）：
${overall.models.map((m, i) => `  #${i + 1} ${f(m.scores.total)} ${f(m.scores.battle)} ${f(m.scores.looks)} ${f(m.scores.action)}  ${m.name}`).join('\n')}
结果写在 ${join(publicDir, 'campaigns', cfg.name, 'art.json')}`);
    return 0;
  }
  console.error(USAGE);
  return 2;
}

main().then(c => process.exit(c), e => { console.error((e as Error).message); process.exit(1); });
