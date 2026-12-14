import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { MatchSummary } from '@arena/harness';
import { DEFAULT_RULES, startXsOf, type RulesId } from '@arena/sim';
import { ensureAnchorsBuilt, REPO_ROOT } from './anchors';
import { poolHash } from '@arena/agent-kit';
import { buildPool, forbiddenFromDirs, POOL_SEED } from './practice';
import { buildPoolCommand, runPoolCheck, runPoolProfile, selectFromCache } from './pool-select';
import { loadCampaign, practiceId, tournamentRulesOf } from './campaign-config';
import { campaignDir, planCampaign, runCampaign, type AttemptRow } from './campaign';
import { reportMarkdown } from './report';
import { engineState } from './provenance';
import { publishCampaign } from './publish';
import { artScores, CRITERIA, CRITERION_LABEL, DEFAULT_AI_VOTE_WEIGHT, loadCampaignVotes, type ArtResult, type Criterion, type Vote } from './art';
import { DEFAULT_SCORING, overallScores } from './overall';
import { blindWorks, latestBoard, prepareBlind } from './blind';
import { captureBlindShots } from './blind-shots';
import { collectMetrics, summarizeMetrics } from './expr-metrics';
import { modelScores, subScores, workScores, type Pricing } from './score';
import { spacingReport } from './spacing';
import { listCustom } from './custom/registry';
import { assertTournamentMode, collectWorks, runTournament, type Work } from './tournament';

const USAGE = `用法：
  pnpm eval campaign <配置文件> [--dry-run] [--only <参赛 id>]
  pnpm eval tournament <配置文件> [--mode own|generic] [--repeats 3] [--workers 6]
  pnpm eval score <配置文件>
  pnpm eval spacing <配置文件>
  pnpm eval publish <配置文件> [--out apps/arena/public]
  pnpm eval blind <配置文件> [--out apps/arena/public]
  pnpm eval blind-shots <配置文件> [--url http://127.0.0.1:5191] [--view hero|front|side|back] [--look classic|pbr|toon] [--size 640] [--only-missing] [--out apps/arena/public]
  pnpm eval pool build <战役[,战役…]> --kind fighter|brain --out eval/practice/<池 id> [--size 8] [--seed N] [--public apps/arena/public]
  pnpm eval pool profile [--workers 6] [--cache eval/practice/.profile-cache.json] [--limit N]
  pnpm eval pool select --out <报告> [--picks eval/practice/.fighter-pool-4-picks.json] [--cache eval/practice/.profile-cache.json] [--seed N]
  pnpm eval pool build-picks <picks.json> --out eval/practice/fighter-pool-4
  pnpm eval pool check <池目录> [--picks <picks.json>] [--workers 6]
  pnpm eval art <配置文件> [--votes eval/art/<名>.json] [--ai-weight 0.25] [--default-action 50|none] [--out apps/arena/public]
  pnpm eval metrics <配置文件>（表现力自动指标：默认动作、判定错位、脚滑、花费；结果写进战役目录 metrics.json / metrics.md）`;

/** 自助法：2000 次，固定种子 */
export const BOOTSTRAP_ITERATIONS = 2000;
export const BOOTSTRAP_SEED = 20261128;

/** 与 arena_spar 相同的两个起始位置，按战役规则版本取（rules-0.8 起 1500 / 2000，之前 1500 / 2500） */
export const tournamentStartXs = (rules: RulesId) => startXsOf(rules);
export const TOURNAMENT_SEED = 1;

const [cmd, ...rest] = process.argv.slice(2);
const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: {
  'dry-run': { type: 'boolean' }, only: { type: 'string' },
  mode: { type: 'string', default: 'own' }, repeats: { type: 'string', default: '3' }, workers: { type: 'string', default: '6' }, out: { type: 'string' }, votes: { type: 'string' },
  'ai-weight': { type: 'string' }, 'default-action': { type: 'string' },
  url: { type: 'string' }, view: { type: 'string' }, look: { type: 'string' }, 'only-missing': { type: 'boolean' },
  kind: { type: 'string' }, size: { type: 'string', default: '8' }, seed: { type: 'string' }, public: { type: 'string' },
  picks: { type: 'string' }, cache: { type: 'string' }, limit: { type: 'string' },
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
  if (cmd === 'pool' && positionals[0] === 'profile') {
    const workers = posInt(values.workers, 'workers');
    if (workers < 1) throw new Error('--workers 至少为 1');
    const cache = await runPoolProfile({
      workers,
      ...(values.public ? { publicDir: resolve(REPO_ROOT, values.public) } : {}),
      ...(values.cache ? { cachePath: resolve(REPO_ROOT, values.cache) } : {}),
      ...(values.limit ? { limit: posInt(values.limit, 'limit') } : {}),
    });
    console.log(`画像完成：共缓存 ${Object.keys(cache).length} 个候选`);
    return 0;
  }
  if (cmd === 'pool' && positionals[0] === 'select') {
    if (!values.out) throw new Error('用法：pnpm eval pool select --out <报告> [--picks <picks.json>] [--cache <cache.json>] [--seed N]');
    const res = await selectFromCache({
      outReport: resolve(REPO_ROOT, values.out),
      outPicks: resolve(REPO_ROOT, values.picks ?? 'eval/practice/.fighter-pool-4-picks.json'),
      ...(values.cache ? { cachePath: resolve(REPO_ROOT, values.cache) } : {}),
      ...(values.seed !== undefined ? { seed: posInt(values.seed, 'seed') } : {}),
    });
    console.log(`选人完成：通过 ${res.filter.passed.length}/${res.filter.passed.length + res.filter.rejected.length}，报告 ${values.out}`);
    return 0;
  }
  if (cmd === 'pool' && positionals[0] === 'build-picks') {
    const picksFile = positionals[1];
    if (!picksFile || !values.out) throw new Error('用法：pnpm eval pool build-picks <picks.json> --out eval/practice/<池 id>');
    await buildPoolCommand({ picksPath: resolve(REPO_ROOT, picksFile), outDir: resolve(REPO_ROOT, values.out) });
    return 0;
  }
  if (cmd === 'pool' && positionals[0] === 'check') {
    const poolDir = positionals[1];
    if (!poolDir) throw new Error('用法：pnpm eval pool check <池目录> [--picks <picks.json>] [--workers 6]');
    const res = await runPoolCheck({
      poolDir: resolve(REPO_ROOT, poolDir),
      ...(values.picks ? { picksPath: resolve(REPO_ROOT, values.picks) } : {}),
      workers: posInt(values.workers, 'workers'),
    });
    console.log(`池内验收（${res.games} 场 BO3，AI 异常 ${res.aiIssues}）：\n` + res.fighters.map(f => `  ${f.id} (${f.category}): ${(f.rate * 100).toFixed(1)}% (${f.wins}胜${f.losses}负${f.draws}平)`).join('\n'));
    const cats = Object.keys(res.matrix);
    if (cats.length) {
      console.log('\n类别交叉得分率矩阵：');
      console.log(`  类别 | ${cats.join(' | ')}`);
      for (const ca of cats) {
        console.log(`  ${ca} | ${cats.map(cb => ca === cb ? '—' : res.matrix[ca]?.[cb] ? `${(res.matrix[ca]![cb]!.rate * 100).toFixed(1)}%` : '—').join(' | ')}`);
      }
    }
    if (res.violations.length) {
      console.error(`未通过项：\n${res.violations.map(v => `  - ${v}`).join('\n')}`);
      return 1;
    }
    console.log('✓ 全部通过（20%–75% 得分率、类别交叉 ≤ 80%、无 AI 异常）');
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
    const { results } = await runTournament(works, { mode, repeats, rules: tournamentRulesOf(cfg), balance: cfg.balance, startXs: tournamentStartXs(tournamentRulesOf(cfg)), seed: TOURNAMENT_SEED, workers: posInt(values.workers, 'workers'), outDir, engine: engineState(REPO_ROOT) });
    console.log(`循环赛（${mode}）：${works.length} 件作品，${results.length} 场，结果写在 ${join(outDir, 'summary.json')}`);
    return 0;
  }
  if (cmd === 'spacing' && file) {
    const cfg = loadCampaign(file);
    const rows = spacingReport(join(campaignDir(cfg), 'tournament-own'));
    console.log(['作品 | 平均距离 | >2m 占比 | 飞行道具伤害占比 | 中跳/分 | 大跳/分 | 中距离普通技 | 收招反击 | 跳过飞行道具 | 推防 | 滚动 | 滚动被打', ...rows.map(r =>
      `${r.key} | ${r.avgDist} | ${(r.farPct * 100).toFixed(1)}% | ${(r.projDamagePct * 100).toFixed(1)}% | ${r.hopsPerMin.toFixed(1)} | ${r.jumpsPerMin.toFixed(1)} | ${(r.midNormalPct * 100).toFixed(1)}% | ${r.recoveryCounters} | ${r.projJumped} | ${r.pushblocks} | ${r.rolls} | ${r.rollPunished}`)].join('\n'));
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
  if (cmd === 'blind-shots' && file) {
    const cfg = loadCampaign(file);
    const publicDir = values.out ?? join(REPO_ROOT, 'apps', 'arena', 'public');
    const view = (values.view ?? 'hero') as 'hero' | 'front' | 'side' | 'back';
    if (!['hero', 'front', 'side', 'back'].includes(view)) throw new Error(`--view 只能是 hero|front|side|back：${view}`);
    const look = values.look;
    if (look !== undefined && look !== 'classic' && look !== 'pbr' && look !== 'toon') {
      throw new Error('--look 只能是 classic|pbr|toon：' + look);
    }
    const shotSize = rest.includes('--size') ? posInt(values.size!, 'size') : 640;
    const r = await captureBlindShots(publicDir, cfg.name, {
      baseUrl: values.url ?? 'http://127.0.0.1:5191',
      view,
      size: shotSize,
      look,
      onlyMissing: Boolean(values['only-missing']),
    });
    console.log(`盲评外形图：${cfg.name}，共 ${r.files.length} 张（新拍 ${r.files.length - r.skipped}、跳过 ${r.skipped}），目录 ${r.dir}`);
    return 0;
  }
  if (cmd === 'art' && file) {
    const cfg = loadCampaign(file);
    const publicDir = values.out ?? join(REPO_ROOT, 'apps', 'arena', 'public');
    const aiWeight = values['ai-weight'] !== undefined ? Number(values['ai-weight']) : DEFAULT_AI_VOTE_WEIGHT;
    if (!(aiWeight > 0)) throw new Error(`--ai-weight 必须是正数：${values['ai-weight']}`);
    const defaultActionScore = values['default-action'] !== undefined ? (values['default-action'] === 'none' ? undefined : Number(values['default-action'])) : 50;
    if (defaultActionScore !== undefined && !(defaultActionScore >= 0 && defaultActionScore <= 100)) throw new Error(`--default-action 必须在 0–100 之间或 none：${values['default-action']}`);
    const { votes, files } = loadCampaignVotes(join(REPO_ROOT, 'eval', 'art'), cfg.name, values.votes);
    if (!votes.length) console.warn(`没有找到投票文件（eval/art/${cfg.name}.json 或 eval/art/${cfg.name}/*.json）：盲评外形记为“待评”，只算战斗分。`);
    const { v, board } = latestBoard(publicDir, cfg.name);
    const { picked, excluded } = blindWorks(board);
    const works = picked.map(p => ({ alias: p.alias, key: p.work.key, name: p.work.name, contestant: p.work.contestant }));
    const aliasOf = new Map(picked.map(p => [p.work.key, p.alias]));
    const contestants = cfg.contestants.map(c => ({ id: c.id, name: c.effort ? `${c.model} (${c.effort})` : c.model }));
    const scoring = cfg.scoring ?? DEFAULT_SCORING;

    const compute = (subset: Vote[], defAct: number | undefined) => {
      const samples = Object.fromEntries(CRITERIA.map(c => [c, [] as Map<string, number>[]])) as Record<Criterion, Map<string, number>[]>;
      const criteria = artScores(works, subset, { iterations: BOOTSTRAP_ITERATIONS, seed: BOOTSTRAP_SEED, aiWeight, onSample: (c, k, r) => { samples[c][k] = r; } });
      const overall = overallScores({
        works: board.works, matches: board.matches.own, contestants,
        art: { criteria, samples, aliasOf }, scoring, iterations: BOOTSTRAP_ITERATIONS, seed: BOOTSTRAP_SEED,
        ...(defAct !== undefined ? { defaultActionScore: defAct } : {}),
      });
      return { criteria, overall };
    };

    const humanList = votes.filter(x => (x.source ?? 'human') === 'human');
    const aiList = votes.filter(x => x.source === 'ai');
    const combined = compute(votes, defaultActionScore);
    const humanView = humanList.length ? compute(humanList, undefined).overall : undefined;
    const aiView = aiList.length ? compute(aiList, defaultActionScore).overall : undefined;
    const raters = [...new Set(votes.map(x => x.rater ?? (x.source === 'ai' ? 'ai' : 'author')))];
    const rater: ArtResult['rater'] = aiList.length && humanList.length ? 'hybrid' : aiList.length ? 'ai' : raters.length > 1 ? 'multi' : 'single';
    const result: ArtResult = {
      version: 2, campaign: cfg.name, boardVersion: v, votes: votes.length, rater,
      criteria: combined.criteria, excluded, overall: combined.overall,
      sources: { humanVotes: humanList.length, aiVotes: aiList.length, aiWeight, raters, defaultActionScore: defaultActionScore ?? null },
      overallViews: { combined: combined.overall, ...(humanView ? { human: humanView } : {}), ...(aiView ? { ai: aiView } : {}) },
    };
    writeFileSync(join(publicDir, 'campaigns', cfg.name, 'art.json'), JSON.stringify(result));
    const line = (w: ArtResult['criteria']['looks']['works'][number]) => `  ${w.rating.toFixed(0).padStart(5)}  ${w.ci ? `[${w.ci[0].toFixed(0)}–${w.ci[1].toFixed(0)}]` : '未被比较'}  ${w.wins}胜${w.losses}负${w.ties}平  ${w.name}（${w.key}）`;
    const f = (x: number | null) => (x === null ? ' 待评' : x.toFixed(1).padStart(5));
    console.log(`美术盲评：${cfg.name}（v${v}），共 ${votes.length} 票（人工 ${humanList.length}、AI ${aiList.length}，AI 权重 ${aiWeight}，动作默认分 ${defaultActionScore ?? '无'}），来源文件 ${files.length} 个
${CRITERIA.map(c => `${CRITERION_LABEL[c]}：\n${combined.criteria[c].works.map(line).join('\n')}`).join('\n')}
总评（总分 / 战斗 / 外形 / 动作）：
${combined.overall.models.map((m, i) => `  #${i + 1} ${f(m.scores.total)} ${f(m.scores.battle)} ${f(m.scores.looks)} ${f(m.scores.action)}  ${m.name}`).join('\n')}
结果写在 ${join(publicDir, 'campaigns', cfg.name, 'art.json')}`);
    return 0;
  }
  console.error(USAGE);
  return 2;
}

main().then(c => process.exit(c), e => { console.error((e as Error).message); process.exit(1); });
