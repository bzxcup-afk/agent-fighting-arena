import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ACTIVE_BALANCE, BAL_6, BAL_7, type MoveDef } from '@arena/spec';
import { DUMMY_MOVES, makeTestPack, type MoveSrc } from '@arena/spec/testing';
import type { BuildReport } from '@arena/bake';
import { initWorkspace } from '../src/workspace';
import { validate } from '../src/check';
import { build } from '../src/build';
import { dockerRunArgs } from '../src/container';
import { getSpec } from '../src/spec-sections';
import { renderSkill, writeAcceptanceFiles } from '../src/acceptance';
import { blocksText } from '../src/block-examples';

const REPO = join(__dirname, '../../..');
const mkWs = (balance?: string) => initWorkspace(join(mkdtempSync(join(tmpdir(), 'ws-bal-')), 'ws'), balance ? { balance } : {});

/** 2SP 对空无敌帧 = 前摇 − 1：bal-7 合法，bal-6 超限 */
function writeUppercut(dir: string) {
  const src = (frames: number): MoveSrc => ({ def: { ...DUMMY_MOVES['2SP'].def, invuln: { kind: 'air', frames }, antiAir: { rise: 500 } } as MoveDef, geo: { ...DUMMY_MOVES['2SP'].geo, extraRecovery: 30 } });
  const startup = (makeTestPack({ '2SP': src(1) }, BAL_7).frames as unknown as { moves: Record<string, { startup: number }> }).moves['2SP']!.startup;
  const { moves, frames } = makeTestPack({ '2SP': src(startup - 1) }, BAL_7);
  mkdirSync(join(dir, 'out'), { recursive: true });
  writeFileSync(join(dir, 'moves.json'), JSON.stringify(moves));
  writeFileSync(join(dir, 'build.py'), '# 合成角色\n');
  writeFileSync(join(dir, 'out', 'frames.json'), JSON.stringify(frames));
  writeFileSync(join(dir, 'out', 'report.json'), JSON.stringify({ ok: true, errors: [], validation: null, defaults: [], defaultBody: false, outDir: join(dir, 'out') }));
}
const invulnErr = (balance: string) => {
  const ws = mkWs(balance);
  writeUppercut(ws.fighterDir('aa'));
  return validate(ws, 'aa').errors.some(e => e.path === 'moves.json#moves.2SP.invuln.frames');
};

describe('工作区固定平衡版本（战役追加尝试不随 ACTIVE_BALANCE 变）', () => {
  it('state 记下 balance；缺省为当前生效版本；旧工作区没有这一项时按当前生效版本；未知版本报错', () => {
    expect(mkWs('bal-6').balance()).toBe(BAL_6);
    expect(mkWs('bal-6').state().balance).toBe('bal-6');
    const ws = mkWs();
    expect(ws.balance()).toBe(ACTIVE_BALANCE);
    const f = join(ws.root, '.arena', 'state.json');
    const { balance: _b, ...old } = JSON.parse(readFileSync(f, 'utf8'));
    writeFileSync(f, JSON.stringify(old));
    expect(ws.balance()).toBe(ACTIVE_BALANCE);
    expect(() => mkWs('bal-99')).toThrow(/bal-99/);
  });
  it('arena_validate 按工作区的平衡版本校验', () => {
    expect(invulnErr('bal-6')).toBe(true);
    expect(invulnErr('bal-7')).toBe(false);
  });
  it('arena_build 把工作区平衡版本交给构建器，容器构建带 --balance', async () => {
    const ws = mkWs('bal-6');
    mkdirSync(ws.fighterDir('aa'), { recursive: true });
    let seen: string | undefined;
    await build(ws, 'aa', async (_d, o) => { seen = o?.balance; return { ok: false, errors: [], validation: null, defaults: [], defaultBody: false, outDir: '' } as BuildReport; });
    expect(seen).toBe('bal-6');
    expect(dockerRunArgs({ image: 'i', src: 's', out: 'o', name: 'n', balance: 'bal-6' }).slice(-2)).toEqual(['--balance', 'bal-6']);
    expect(dockerRunArgs({ image: 'i', src: 's', out: 'o', name: 'n' })).not.toContain('--balance');
  });
  it('balance、blocks 分节按工作区版本给参数', () => {
    const t = (getSpec(REPO, 'balance', BAL_6) as { text: string }).text;
    expect(t).toContain('"version": "bal-6"');
    expect(t).toContain('"startupMinus": 4');
    expect(blocksText(BAL_6)).toContain('平衡版本 bal-6');
  });
  it('SKILL.md 的占位符按工作区版本填写，写出的文件里没有残留占位符', () => {
    expect(renderSkill('{{BALANCE}}：≤ `{{V5}}`', BAL_6)).toBe('bal-6：≤ `min(前摇 − 4, 12)`');
    expect(renderSkill('{{V5}}', BAL_7)).toBe('min(前摇 − 1, 12)');
    const root = mkdtempSync(join(tmpdir(), 'acc-bal-'));
    writeAcceptanceFiles(root, REPO, undefined, {}, { balance: BAL_6 });
    const skill = readFileSync(join(root, 'SKILL.md'), 'utf8');
    expect(skill).not.toContain('{{');
    expect(skill).toContain('min(前摇 − 4, 12)');
    expect(skill).not.toContain('min(前摇 − 1, 12)');
  });
});
