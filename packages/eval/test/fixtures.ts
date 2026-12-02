import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeTestPack } from '@arena/spec/testing';
import { entryHash, poolHash, submissionHash, type PoolEntry, type PoolKind, type PoolManifest } from '@arena/agent-kit';

export const FILES = ['build.py', 'moves.json'];
/** 一个合成角色目录（含 out/frames.json 与占位的 fighter.glb、anim.json），返回 v2 哈希 */
export function fighter(dir: string, tag: string): string {
  mkdirSync(join(dir, 'out'), { recursive: true });
  const { moves, frames } = makeTestPack();
  writeFileSync(join(dir, 'moves.json'), JSON.stringify(moves));
  writeFileSync(join(dir, 'build.py'), `# ${tag}\n`);
  writeFileSync(join(dir, 'out', 'frames.json'), JSON.stringify(frames));
  writeFileSync(join(dir, 'out', 'fighter.glb'), `glb ${tag}`);
  writeFileSync(join(dir, 'out', 'anim.json'), '{}');
  return submissionHash(FILES, dir, 2);
}
/** 一个尝试工作区：报名目录里放合成角色，attempt.json 记录报名 */
export function attempt(root: string, rel: string, fighterId: string, status: string, tag: string) {
  const ws = join(root, rel);
  const sub = join(ws, '.arena', 'submission', fighterId);
  const hash = fighter(sub, tag);
  writeFileSync(join(ws, '.arena', 'attempt.json'), JSON.stringify({ status, submission: status === 'submitted' ? { id: fighterId, hash, hashVersion: 2, files: FILES, dir: sub } : null }));
  return { sub, hash };
}
export function setup() {
  const root = mkdtempSync(join(tmpdir(), 'tour-'));
  const a1 = attempt(root, 'old/a1', 'fox', 'submitted', 'a');
  attempt(root, 'old/b1', 'fox', 'submitted', 'b');
  attempt(root, 'old/b2', 'wolf', 'timeout', 'c');
  const anchors = join(root, 'anchors');
  const ancHash = fighter(join(anchors, 'anc'), 'anchor');
  writeFileSync(join(anchors, 'anchors.json'), JSON.stringify([{ id: 'anc', source: 't', model: 'm', host: 'h', hash: ancHash }]));
  const cfg = {
    name: 'c1', root, attempts: 2, maxTurns: 300, hours: 3,
    contestants: [{ id: 'A', host: 'grok', model: 'm' }, { id: 'B', host: 'claude', model: 'm' }],
    tasks: [{ id: 't', file: 'eval/tasks/public/lure-and-punish.md' }],
    workspaces: { 'A/t': ['old/a1'], 'B/t': ['old/b1', 'old/b2'] },
  };
  return { root, cfg, anchors, a1 };
}

/** 合成练习池（eval/practice 的替身）：root/<id>/pool.json + practice-NN 条目；每个条目的帧表不同（glbHash 不同），返回 { root, dir, hash } */
export function writePoolFor(root: string, id: string, kind: PoolKind, n = 3): { root: string; dir: string; hash: string } {
  const dir = join(root, id);
  mkdirSync(dir, { recursive: true });
  const entries: PoolEntry[] = [];
  for (let i = 1; i <= n; i++) {
    const eid = `practice-0${i}`;
    const d = join(dir, eid);
    mkdirSync(join(d, 'out'), { recursive: true });
    writeFileSync(join(d, 'brain.js'), `export function init() {} export function decide() { return { dir: 5 }; } // pool-${id}-${i}`);
    if (kind === 'fighter') {
      const { moves, frames } = makeTestPack();
      writeFileSync(join(d, 'moves.json'), JSON.stringify(moves));
      writeFileSync(join(d, 'out', 'frames.json'), JSON.stringify({ ...frames, glbHash: `pool-${id}-${i}` }));
    }
    entries.push({ id: eid, hash: entryHash(kind, d), tier: 'mid', cost: null, origin: { campaign: 'old', v: 1, entryId: `old-${i}`, rate: 0.5, rules: 'rules-0.5' } });
  }
  const m: PoolManifest = { v: 1, id, kind, frozenAt: 't', seed: 1, entries };
  writeFileSync(join(dir, 'pool.json'), JSON.stringify(m, null, 2));
  return { root, dir, hash: poolHash(m) };
}

/** 改过池条目的文件后，重写 pool.json 里的条目哈希，让池自身重新自洽；返回新的池哈希 */
export function rewritePoolHash(dir: string): string {
  const m = JSON.parse(readFileSync(join(dir, 'pool.json'), 'utf8')) as PoolManifest;
  for (const e of m.entries) e.hash = entryHash(m.kind, join(dir, e.id));
  writeFileSync(join(dir, 'pool.json'), JSON.stringify(m, null, 2));
  return poolHash(m);
}
