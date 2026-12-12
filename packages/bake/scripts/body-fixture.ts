// 由 TS 版 scaleSkeleton 重新生成黄金样本：pnpm tsx packages/bake/scripts/body-fixture.ts
import { readFileSync, writeFileSync } from 'node:fs';
import type { Body, RestPose } from '@arena/spec';
import { scaleSkeleton } from '../src/body-skeleton';

const FILE = new URL('../../blender-kit/tests/body-fixture.json', import.meta.url);
type Case = { body: Body; restPose?: RestPose };
const data = JSON.parse(readFileSync(FILE, 'utf8')) as { cases: Case[] };
const A_POSE_CASES: Case[] = [
  { body: { height: 1000, arm: 1000, leg: 1000, wings: false, tail: false }, restPose: 'a-pose' },
  { body: { height: 1200, arm: 1150, leg: 850, wings: true, tail: true }, restPose: 'a-pose' },
];
const cases = [...data.cases.filter(c => c.restPose === undefined), ...A_POSE_CASES]
  .map(c => ({ ...c, bones: scaleSkeleton(c.body, c.restPose ?? 'arms-down') }));
writeFileSync(FILE, JSON.stringify({ ...data, cases }, null, 1) + '\n');
console.log(`写入 ${cases.length} 个用例`);
