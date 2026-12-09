import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initWorkspace, submit, AI_FIGHTER_ID } from '@arena/agent-kit';
import { writeRoster } from '../../agent-kit/test/fixtures';
import { campaignDir } from '../src/campaign';
import { collectWorks, runTournament } from '../src/tournament';
import { publishCampaign } from '../src/publish';
import { assertTournamentMode } from '../src/tournament';

const BRAIN = (tag: string) => `// ${tag}\nexport function init() {} export function decide() { return { dir: ${tag === 'a' ? 6 : 4} }; }`;

/** 一个合成的 AI 战役：两个参赛配置各一次报名 + 公共角色 paper-crane（合成） */
async function aiCampaign() {
  const root = mkdtempSync(join(tmpdir(), 'aic-'));
  const fightersRoot = writeRoster(root);
  // 合成公共角色补上发布需要的渲染文件
  writeFileSync(join(fightersRoot, 'paper-crane', 'out', 'fighter.glb'), 'glb');
  writeFileSync(join(fightersRoot, 'paper-crane', 'out', 'anim.json'), '{}');
  const ws: Record<string, string[]> = {};
  for (const [c, tag] of [['A', 'a'], ['B', 'b']] as const) {
    const rel = `old/${c}`;
    const w = initWorkspace(join(root, rel), { ai: { fighter: 'paper-crane', fightersRoot } });
    writeFileSync(join(w.root, 'fighters', AI_FIGHTER_ID, 'brain.js'), BRAIN(tag));
    const s = await submit(w, AI_FIGHTER_ID, { fightersRoot });
    writeFileSync(join(w.root, '.arena', 'attempt.json'), JSON.stringify({ status: 'submitted', submission: s }));
    ws[`${c}/m`] = [rel];
  }
  const cfg = {
    name: 'aic', root, attempts: 1, maxTurns: 10, hours: 1,
    contestants: [{ id: 'A', host: 'grok', model: 'm' }, { id: 'B', host: 'claude', model: 'm' }],
    tasks: [{ id: 'm', file: 'eval/tasks/public/lure-and-punish.md', kind: 'ai', fighter: 'paper-crane' }],
    workspaces: ws,
  };
  return { root, cfg, fightersRoot };
}

describe('AI 战役', () => {
  it('作品 = 报名 + 4 个基线；基线驾驶公共角色、用对应风格的通用 AI；没有美术锚点', async () => {
    const { cfg, fightersRoot } = await aiCampaign();
    const works = await collectWorks(cfg as never, { fightersRoot });
    expect(works.map(w => w.key).sort()).toEqual(['A/m/a1', 'B/m/a1', 'baseline/balanced', 'baseline/counter', 'baseline/pressure', 'baseline/zoner']);
    const b = works.find(w => w.key === 'baseline/zoner')!;
    expect(b).toMatchObject({ kind: 'anchor', brain: 'generic:zoner', dir: join(fightersRoot, 'paper-crane'), label: '通用 AI（zoner）' });
    expect(works.find(w => w.key === 'A/m/a1')!.brain).toBeUndefined();
  });

  it('公共角色（报名和基线）按 ROSTER_BALANCE 加载，与练习时一致，不按战役 balance', async () => {
    const { cfg, fightersRoot } = await aiCampaign();
    const works = await collectWorks({ ...cfg, balance: 'bal-4' } as never, { fightersRoot });
    expect(new Set(works.map(w => w.balance))).toEqual(new Set(['bal-3']));
  });

  it('镜像循环赛：每件作品用自己的 AI；发布时逐场核对通过，基线名字是"通用 AI（风格）"', async () => {
    const { cfg, fightersRoot } = await aiCampaign();
    const works = await collectWorks(cfg as never, { fightersRoot });
    const { entrants } = await runTournament(works, { mode: 'own', repeats: 1, startXs: [1500], seed: 1, workers: 0, outDir: join(campaignDir(cfg as never), 'tournament-own') });
    expect(entrants.find(e => e.key === 'baseline/pressure')!.brain).toBe('generic:pressure');
    expect(entrants.find(e => e.key === 'A/m/a1')!.brain).toBeUndefined();
    const pub = mkdtempSync(join(tmpdir(), 'aicpub-'));
    const r = await publishCampaign(cfg as never, { publicDir: pub, ledgerDir: mkdtempSync(join(tmpdir(), 'aicl-')), fightersRoot, iterations: 50, seed: 1 } as never);
    expect(r.board.works.find(w => w.key === 'baseline/counter')!.name).toBe('通用 AI（counter）');
    expect(r.board.models.own.map(m => m.contestant).sort()).toEqual(['A', 'B']);
  }, 300_000);

  it('基线的 AI 与回放对不上（风格写错）：发布拒绝', async () => {
    const { cfg, fightersRoot } = await aiCampaign();
    const works = await collectWorks(cfg as never, { fightersRoot });
    const tampered = works.map(w => (w.key === 'baseline/zoner' ? { ...w, brain: 'generic:pressure' } : w));
    await runTournament(tampered, { mode: 'own', repeats: 1, startXs: [1500], seed: 1, workers: 0, outDir: join(campaignDir(cfg as never), 'tournament-own') });
    await expect(publishCampaign(cfg as never, { publicDir: mkdtempSync(join(tmpdir(), 'p-')), ledgerDir: mkdtempSync(join(tmpdir(), 'l-')), fightersRoot, iterations: 50, seed: 1 } as never)).rejects.toThrow(/AI（名称或策略旋钮）与当前作品不一致/);
  }, 300_000);

  it('配置：ai 题必须给 fighter；一个战役里不能混合题型', async () => {
    const { loadCampaign } = await import('../src/campaign-config');
    const dir = mkdtempSync(join(tmpdir(), 'cfg-'));
    const f = join(dir, 'c.json');
    const base = { name: 'c', contestants: [{ id: 'a', host: 'grok', model: 'm' }], attempts: 1, maxTurns: 1, hours: 1 };
    writeFileSync(f, JSON.stringify({ ...base, tasks: [{ id: 't', file: 'eval/tasks/public/lure-and-punish.md', kind: 'ai' }] }));
    expect(() => loadCampaign(f)).toThrow(/fighter/);
    writeFileSync(f, JSON.stringify({ ...base, tasks: [{ id: 't', file: 'eval/tasks/public/lure-and-punish.md', kind: 'ai', fighter: 'paper-crane' }, { id: 'u', file: 'eval/tasks/public/lure-and-punish.md' }] }));
    expect(() => loadCampaign(f)).toThrow(/混合/);
  });
  it('AI 战役拒绝通用 AI 循环赛', () => {
    expect(() => assertTournamentMode({ tasks: [{ kind: 'ai', fighter: 'paper-crane' }] } as never, 'generic')).toThrow(/镜像战/);
    expect(() => assertTournamentMode({ tasks: [{ kind: 'ai', fighter: 'paper-crane' }] } as never, 'own')).not.toThrow();
    expect(() => assertTournamentMode({ tasks: [{}] } as never, 'generic')).not.toThrow();
  });

  it('报名不是 AI 题（例如映射到了普通造角色的工作区）：拒绝', async () => {
    const { cfg, fightersRoot, root } = await aiCampaign();
    const f = join(root, 'old', 'A', '.arena', 'attempt.json');
    const a = JSON.parse(readFileSync(f, 'utf8'));
    delete a.submission.kind;
    writeFileSync(f, JSON.stringify(a));
    await expect(collectWorks(cfg as never, { fightersRoot })).rejects.toThrow(/不是 AI 题的报名/);
  });

  it('公共角色在报名之后被改过（不再是同一个角色）：拒绝，不跑非镜像的对局', async () => {
    const { cfg, fightersRoot } = await aiCampaign();
    const m = join(fightersRoot, 'paper-crane', 'moves.json');
    // 内容合法、只换了排版：帧表哈希（按原文计算）就变了，相当于公共角色被重建过
    writeFileSync(m, JSON.stringify(JSON.parse(readFileSync(m, 'utf8')), null, 2));
    await expect(collectWorks(cfg as never, { fightersRoot })).rejects.toThrow(/不是同一个角色/);
  });
});
