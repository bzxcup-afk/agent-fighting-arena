import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeTestPack } from '@arena/spec/testing';
import { submissionHash } from '@arena/agent-kit';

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
