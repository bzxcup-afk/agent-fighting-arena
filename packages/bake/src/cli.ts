import { buildFighter } from './build';
import { parseBuildArgs } from './cli-args';

let parsed: ReturnType<typeof parseBuildArgs>;
try {
  parsed = parseBuildArgs(process.argv.slice(2));
} catch (e) {
  console.error((e as Error).message);
  process.exit(2);
}
const r = await buildFighter(parsed.dir, { ...(parsed.out ? { outDir: parsed.out } : {}), ...(parsed.balance ? { balance: parsed.balance } : {}) });
if (parsed.json) {
  console.log(JSON.stringify(r));
  process.exit(r.ok ? 0 : 1);
}
if (r.validation) console.log(`预算 ${r.validation.total} / ${r.validation.budget}`, JSON.stringify(r.validation.costs));
if (r.defaultBody) console.log('注意：没有自制外形，已使用默认人偶（不进美术榜）');
if (r.defaults.length) console.log(`使用了默认通用动作：${r.defaults.join(', ')}`);
for (const e of r.errors) {
  console.log(`✗ ${e.path}: ${JSON.stringify(e.actual)}（允许：${e.allowed}）${e.hint ? ` 提示：${e.hint}` : ''}`);
}
console.log(r.ok ? `✓ 构建通过：${r.outDir}` : `✗ 构建失败：${r.outDir}`);
process.exit(r.ok ? 0 : 1);
