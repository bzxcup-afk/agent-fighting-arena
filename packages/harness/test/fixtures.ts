import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTestPack } from '@arena/spec/testing';

/** 在 root 下生成一个用合成帧表的角色包，返回角色目录 */
export function writePack(
  root: string,
  id: string,
  o: { brain?: string; manifest?: unknown; noFrames?: boolean; moves?: Parameters<typeof makeTestPack>[0] } = {},
): string {
  const dir = join(root, id);
  mkdirSync(join(dir, 'out'), { recursive: true });
  const { moves, frames } = makeTestPack(o.moves);
  writeFileSync(join(dir, 'moves.json'), JSON.stringify(moves));
  if (!o.noFrames) writeFileSync(join(dir, 'out', 'frames.json'), JSON.stringify(frames));
  if (o.brain !== undefined) writeFileSync(join(dir, 'brain.js'), o.brain);
  if (o.manifest !== undefined) writeFileSync(join(dir, 'manifest.json'), JSON.stringify(o.manifest));
  return dir;
}

export const PASSIVE = `export function decide(){ return { dir: 5 }; }`;

/** 测试夹具一律按 bal-0 校验（切换生效版本后仍然成立） */
export const TEST_BALANCE = 'bal-0';
