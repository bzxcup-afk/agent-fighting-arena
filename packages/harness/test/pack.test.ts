import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it, expect } from 'vitest';
import { BAL_3 } from '@arena/spec';
import { DUMMY_MOVES, makeTestPack } from '@arena/spec/testing';
import { GENERIC_STYLES } from '@arena/ai-runtime';
import { loadPack, resolveBrain } from '../src/pack';
import { PASSIVE, TEST_BALANCE, writePack } from './fixtures';

const root = mkdtempSync(join(tmpdir(), 'arena-pack-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('loadPack', () => {
  it('没有 brain.js 时用通用 AI 均衡风格', () => {
    const p = loadPack(writePack(root, 'plain'), { balance: TEST_BALANCE });
    expect(p.id).toBe('plain');
    expect(p.brain.name).toBe('generic:balanced');
    expect(p.brain.strategy).toEqual(GENERIC_STYLES.balanced);
    expect(p.fighter.moves['5L']).toBeDefined();
    expect(p.packHash).toMatch(/^[0-9a-f]{64}$/);
  });
  it('有 brain.js 时用它，策略取 manifest 的默认值', () => {
    const p = loadPack(writePack(root, 'own', {
      brain: PASSIVE,
      manifest: { specVersion: '0.3', name: '自带', strategy: { k: { value: 0.3, min: 0, max: 1, description: '' } } },
    }), { balance: TEST_BALANCE });
    expect(p.brain.name).toBe('brain.js');
    expect(p.brain.source).toBe(PASSIVE);
    expect(p.brain.strategy).toEqual({ k: 0.3 });
    expect(p.brain.hash).toMatch(/^[0-9a-f]{64}$/);
  });
  it('缺少构建产物时提示先构建', () => {
    expect(() => loadPack(writePack(root, 'nobuild', { noFrames: true }), { balance: TEST_BALANCE })).toThrow(/pnpm fg build/);
  });
  it('manifest 不合法时报出路径', () => {
    expect(() => loadPack(writePack(root, 'badman', { manifest: { specVersion: '0.3', name: '' } }), { balance: TEST_BALANCE })).toThrow(/manifest\.json#name/);
  });
  it('帧表被改坏时校验失败', () => {
    const dir = writePack(root, 'tampered');
    writeFileSync(join(dir, 'out', 'frames.json'), '{"specVersion":"0.3","glbHash":"x","moves":{}}');
    expect(() => loadPack(dir, { balance: TEST_BALANCE })).toThrow(/校验失败/);
  });
  it('legacy: true 按旧平衡版本编译在当前版本超预算的旧角色', () => {
    const dir = writePack(root, 'legacy-bal3');
    const { moves, frames } = makeTestPack({ '5SP': DUMMY_MOVES['5SP'] }, BAL_3);
    writeFileSync(join(dir, 'moves.json'), JSON.stringify(moves));
    writeFileSync(join(dir, 'out', 'frames.json'), JSON.stringify(frames));
    expect(() => loadPack(dir)).toThrow(/校验失败/);
    // 来源版本不明：能编译，但不记版本（rules-0.7 下按旧角色补帧）
    expect(loadPack(dir, { legacy: true }).fighter.balance).toBeUndefined();
    // 来源版本已知：记下来
    expect(loadPack(dir, { legacy: true, balance: 'bal-3' }).fighter.balance).toBe('bal-3');
  });
});

describe('resolveBrain', () => {
  const p = () => loadPack(writePack(root, `r${Math.random().toString(36).slice(2)}`, { brain: PASSIVE }), { balance: TEST_BALANCE });
  it('generic:<风格>', () => {
    const b = resolveBrain(p(), 'generic:zoner');
    expect(b.name).toBe('generic:zoner');
    expect(b.strategy).toEqual(GENERIC_STYLES.zoner);
  });
  it('generic 等于 generic:balanced', () => {
    expect(resolveBrain(p(), 'generic').name).toBe('generic:balanced');
  });
  it('未知风格报错', () => {
    expect(() => resolveBrain(p(), 'generic:ninja')).toThrow(/ninja/);
  });
  it('文件路径', () => {
    const f = join(root, 'x.js');
    writeFileSync(f, PASSIVE);
    expect(resolveBrain(p(), f).source).toBe(PASSIVE);
  });
  it('不传时用角色自带的', () => {
    expect(resolveBrain(p()).name).toBe('brain.js');
  });
});
