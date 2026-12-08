import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkStage } from './stage-check';

const stages = resolve(import.meta.dirname, '../../../stages');
const args = process.argv.slice(2);
const ids = args.length ? args : readdirSync(stages, { withFileTypes: true })
  .filter(entry => entry.isDirectory() && existsSync(join(stages, entry.name, 'stage.glb')))
  .map(entry => entry.name)
  .sort();

if (!ids.length) {
  console.error('未找到待验收场景');
  process.exitCode = 1;
}
for (const id of ids) {
  let issues: string[];
  if (id === '.' || id === '..' || /[/\\:\0]/u.test(id)) {
    issues = ['请提供场景目录名，例如 meridian-court'];
  } else {
    try {
      issues = await checkStage(readFileSync(join(stages, id, 'stage.glb')));
    } catch (error) {
      issues = ['无法读取 stage.glb：' + (error instanceof Error ? error.message : String(error))];
    }
  }
  if (issues.length) {
    console.error('✗ ' + id + '\n' + issues.map(issue => '  - ' + issue).join('\n'));
    process.exitCode = 1;
  } else {
    console.log('✓ ' + id);
  }
}
