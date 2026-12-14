import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadCampaign, practiceId, tournamentRulesOf } from '../src/campaign-config';
import { REPO_ROOT } from '../src/anchors';

const write = (o: unknown) => { const d = mkdtempSync(join(tmpdir(), 'cc-')); const f = join(d, 'c.json'); writeFileSync(f, JSON.stringify(o)); return f; };
const ok = { name: 'c1', contestants: [{ id: 'a@grok', host: 'grok', model: 'm' }], tasks: [{ id: 't', file: 'eval/tasks/public/lure-and-punish.md' }], attempts: 3, maxTurns: 300, hours: 3 };

describe('战役配置', () => {
  it('合法配置通过', () => { expect(loadCampaign(write(ok)).contestants[0]!.id).toBe('a@grok'); });
  it('宿主可以是 codex', () => {
    const c = loadCampaign(write({ ...ok, contestants: [{ id: 'gpt@codex', host: 'codex', model: 'gpt-6.2-astra', effort: 'xhigh' }] }));
    expect(c.contestants[0]!.host).toBe('codex');
  });
  it('宿主可以是 antigravity（手动宿主）', () => {
    const c = loadCampaign(write({ ...ok, contestants: [{ id: 'gemini@antigravity', host: 'antigravity', model: 'Gemini 4 Hydrogen' }] }));
    expect(c.contestants[0]!.host).toBe('antigravity');
  });
  it('可选 balance：只接受已知平衡版本', () => {
    expect(loadCampaign(write(ok)).balance).toBeUndefined();
    expect(loadCampaign(write({ ...ok, balance: 'bal-2' })).balance).toBe('bal-2');
    expect(() => loadCampaign(write({ ...ok, balance: 'bal-99' }))).toThrow(/未知的平衡版本/);
  });
  it('可选 skeleton：只接受 arena-humanoid-1 / arena-humanoid-2', () => {
    expect(loadCampaign(write(ok)).skeleton).toBeUndefined();
    expect(loadCampaign(write({ ...ok, skeleton: 'arena-humanoid-2' })).skeleton).toBe('arena-humanoid-2');
    expect(() => loadCampaign(write({ ...ok, skeleton: 'arena-humanoid-3' }))).toThrow();
  });
  it('次数越界、墙钟越界、题目文件不存在、参赛 id 重复：都拒绝', () => {
    for (const bad of [
      { ...ok, attempts: 0 }, { ...ok, hours: 5 },
      { ...ok, tasks: [{ id: 't', file: 'eval/tasks/public/nope.md' }] },
      { ...ok, contestants: [ok.contestants[0], ok.contestants[0]] },
      { ...ok, contestants: [{ id: 'A B', host: 'grok', model: 'm' }] },
      { ...ok, contestants: [{ id: 'x', host: 'gemini', model: 'm' }] },
    ]) expect(() => loadCampaign(write(bad)), JSON.stringify(bad).slice(0, 80)).toThrow();
  });
  it('可选 root 与 workspaces：root 缺省为仓库根；workspaces 的键必须是已有的 <参赛>/<题目>', () => {
    expect(loadCampaign(write(ok)).root).toBe(REPO_ROOT);
    const c = loadCampaign(write({ ...ok, workspaces: { 'a@grok/t': ['runs/x/grok-a1'] } }));
    expect(c.workspaces).toEqual({ 'a@grok/t': ['runs/x/grok-a1'] });
    expect(() => loadCampaign(write({ ...ok, workspaces: { 'b@grok/t': ['runs/x'] } }))).toThrow(/b@grok\/t/);
  });
  it('仓库里的 p2-first.json 是合法配置', () => {
    const c = loadCampaign(join(REPO_ROOT, 'eval', 'campaigns', 'p2-first.json'));
    expect(c.contestants.map(x => x.id)).toEqual(['deepseek@claude', 'grok-4.6@grok']);
    expect([c.attempts, c.maxTurns, c.hours]).toEqual([3, 300, 3]);
  });
});

describe('S2 正式赛季配置', () => {
  it('s2-champion 用 champion 题、带练习池 fighter-pool-1，其余条件与 S1 相同', () => {
    const s2 = loadCampaign(join(REPO_ROOT, 'eval', 'campaigns', 's2-champion.json'));
    const s1 = loadCampaign(join(REPO_ROOT, 'eval', 'campaigns', 's1-champion.json'));
    expect(practiceId(s2)).toBe('fighter-pool-1');
    expect(practiceId(s1)).toBeNull();
    expect(s2.tasks).toEqual(s1.tasks);
    expect([s2.attempts, s2.maxTurns, s2.hours, s2.spar]).toEqual([s1.attempts, s1.maxTurns, s1.hours, s1.spar]);
  });
});

describe('战役配置：practice', () => {
  it('写池 id 通过；"none" 或没写 = 旧条件；非法 id 拒绝', () => {
    expect(loadCampaign(write({ ...ok, practice: 'fighter-pool-1' })).practice).toBe('fighter-pool-1');
    expect(practiceId(loadCampaign(write({ ...ok, practice: 'none' })))).toBeNull();
    expect(practiceId(loadCampaign(write(ok)))).toBeNull();
    expect(practiceId(loadCampaign(write({ ...ok, practice: 'fighter-pool-1' })))).toBe('fighter-pool-1');
    expect(() => loadCampaign(write({ ...ok, practice: '../x' }))).toThrow(/practice/);
  });
  it('rules 字段：可选，只接受已知规则版本', () => {
    expect(loadCampaign(write({ ...ok, rules: 'rules-0.6' })).rules).toBe('rules-0.6');
    expect(loadCampaign(write({ ...ok, rules: 'rules-0.9' })).rules).toBe('rules-0.9');
    expect(loadCampaign(write(ok)).rules).toBeUndefined();
    expect(() => loadCampaign(write({ ...ok, rules: 'rules-0.10' }))).toThrow(/rules/);
  });
  it('tournamentRules：循环赛另用的规则版本，缺省同 rules；tournamentRulesOf 取生效值', () => {
    const c = loadCampaign(write({ ...ok, rules: 'rules-0.9', tournamentRules: 'rules-0.9.1' }));
    expect(c.rules).toBe('rules-0.9');
    expect(tournamentRulesOf(c)).toBe('rules-0.9.1');
    expect(tournamentRulesOf(loadCampaign(write({ ...ok, rules: 'rules-0.9' })))).toBe('rules-0.9');
    expect(tournamentRulesOf(loadCampaign(write(ok)))).toBe('rules-0.5');
    expect(() => loadCampaign(write({ ...ok, tournamentRules: 'rules-0.10' }))).toThrow(/tournamentRules/);
  });
});
