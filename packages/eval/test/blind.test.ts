import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blindAlias, blindWorks, prepareBlind } from '../src/blind';

interface W { key: string; entryId: string; hash: string | null; defaultBody?: boolean | null; fx?: boolean }
const W1: W = { key: 'deepseek@claude/t/a1', entryId: 'deepseek-claude-t-a1', hash: 'h1', defaultBody: false, fx: true };
const W2: W = { key: 'grok-4.6@grok/t/a1', entryId: 'grok-4.6-grok-t-a1', hash: 'h2', defaultBody: false };
const W3: W = { key: 'grok-4.6@grok/t/a2', entryId: 'grok-4.6-grok-t-a2', hash: 'h3', defaultBody: true };
const W4: W = { key: 'anchor/x', entryId: 'anchor-x', hash: null };

/** 一个只有盲评需要的字段的"已发布战役"：v1 只有 W1，v2 是全部 */
function published(works: W[] = [W1, W2, W3, W4]) {
  const pub = mkdtempSync(join(tmpdir(), 'blind-'));
  const root = join(pub, 'campaigns', 'c1');
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, 'versions.json'), JSON.stringify([{ v: 1, id: 'a', publishedAt: '', publisher: null }, { v: 2, id: 'b', publishedAt: '', publisher: null }]));
  const write = (v: number, ws: W[]) => {
    const dir = join(root, `v${v}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'board.json'), JSON.stringify({ version: 2, name: 'c1', works: ws.map(w => ({ key: w.key, entryId: w.entryId, hash: w.hash, defaultBody: w.defaultBody, name: `secret-${w.entryId}` })) }));
    for (const w of ws) {
      const f = join(dir, 'fighters', w.entryId);
      mkdirSync(f, { recursive: true });
      for (const n of ['fighter.glb', 'frames.json', 'anim.json', 'moves.json']) writeFileSync(join(f, n), `${n} ${w.key}`);
      writeFileSync(join(f, 'manifest.json'), JSON.stringify({ name: 'secret', author: { model: 'deepseek', host: 'claude' } }));
      writeFileSync(join(f, 'DESIGN.md'), 'secret design');
      writeFileSync(join(f, 'brain.js'), 'secret brain');
      if (w.fx) writeFileSync(join(f, 'fx.json'), '{}');
    }
  };
  write(1, [W1]);
  write(2, works);
  return { pub, root };
}

describe('blindAlias', () => {
  it('由作品哈希派生：同一哈希同一别名，不同哈希不同别名，12 位十六进制', () => {
    expect(blindAlias('h1')).toMatch(/^[0-9a-f]{12}$/);
    expect(blindAlias('h1')).toBe(blindAlias('h1'));
    expect(blindAlias('h1')).not.toBe(blindAlias('h2'));
  });
});

describe('prepareBlind', () => {
  it('取最新版本；排除默认人偶与没有哈希的作品并说明原因', () => {
    const { pub } = published();
    const r = prepareBlind(pub, 'c1');
    expect(r.v).toBe(2);
    expect(r.entries.map(e => e.id).sort()).toEqual([blindAlias('h1'), blindAlias('h2')].sort());
    expect(r.excluded).toEqual([
      { key: W3.key, reason: '使用默认人偶（不进美术榜，spec D9）' },
      { key: W4.key, reason: '没有作品哈希' },
    ]);
  });

  it('盲评集里没有任何可识别信息：只有别名和渲染文件', () => {
    const { pub, root } = published();
    const r = prepareBlind(pub, 'c1');
    const index = readFileSync(join(root, 'blind', 'index.json'), 'utf8');
    for (const s of ['deepseek', 'grok', 'claude', 'secret', 'anchor', 't/a1', 'a1']) expect(index).not.toContain(s);
    for (const e of r.entries) {
      expect(e.base).toBe(`/campaigns/c1/blind/${e.id}/`);
      const files = readdirSync(join(root, 'blind', e.id)).sort();
      expect(files.filter(f => !['anim.json', 'fighter.glb', 'frames.json', 'fx.json', 'moves.json'].includes(f))).toEqual([]);
    }
    const a1 = r.entries.find(e => e.id === blindAlias('h1'))!;
    expect(a1.files).toEqual(['fx.json']);
    expect(readFileSync(join(root, 'blind', a1.id, 'fighter.glb'), 'utf8')).toBe(`fighter.glb ${W1.key}`);
    expect(r.entries.find(e => e.id === blindAlias('h2'))!.files).toEqual([]);
  });

  it('重新生成：整体替换旧的盲评集，不留旧别名目录与临时目录', () => {
    const { pub, root } = published();
    mkdirSync(join(root, 'blind', 'stale'), { recursive: true });
    prepareBlind(pub, 'c1');
    expect(existsSync(join(root, 'blind', 'stale'))).toBe(false);
    expect(readdirSync(root).filter(f => f.startsWith('.tmp'))).toEqual([]);
  });

  it('还没发布：报错', () => {
    expect(() => prepareBlind(mkdtempSync(join(tmpdir(), 'nopub-')), 'c1')).toThrow(/还没有发布/);
  });

  it('两件作品哈希相同（别名冲突）：报错', () => {
    const { pub } = published([W1, { ...W2, hash: 'h1' }]);
    expect(() => prepareBlind(pub, 'c1')).toThrow(/别名重复/);
  });
});

describe('blindWorks', () => {
  it('没有 defaultBody 字段的旧版本 board：照常参加', () => {
    const r = blindWorks({ works: [{ key: 'k', entryId: 'e', hash: 'h' }] } as never);
    expect(r.picked.map(p => p.alias)).toEqual([blindAlias('h')]);
  });
  it('锚点不进盲评，只评正式参赛作品', () => {
    const r = blindWorks({ works: [{ key: 'anchor/x', entryId: 'a', kind: 'anchor', hash: 'h1' }, { key: 'm/1', entryId: 'e', kind: 'entry', hash: 'h2' }] } as never);
    expect(r.picked.map(p => p.work.key)).toEqual(['m/1']);
    expect(r.excluded[0]!.key).toBe('anchor/x');
  });
});

describe('moveDir', () => {
  it('改名被占用（Windows 上 Vite 监视 public/ 时 EPERM）：退回复制', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, readFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { moveDir } = await import('../src/blind');
    const d = mkdtempSync(join(tmpdir(), 'movedir-'));
    mkdirSync(join(d, 'a'));
    writeFileSync(join(d, 'a', 'x.json'), '1');
    moveDir(join(d, 'a'), join(d, 'b'), () => { throw Object.assign(new Error('busy'), { code: 'EPERM' }); });
    expect(readFileSync(join(d, 'b', 'x.json'), 'utf8')).toBe('1');
    expect(() => moveDir(join(d, 'a'), join(d, 'c'), () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); })).toThrow('x');
  });
});
