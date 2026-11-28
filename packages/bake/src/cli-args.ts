import { parseArgs } from 'node:util';

export interface BuildArgs { dir: string; out?: string; json: boolean }

export function parseBuildArgs(argv: string[]): BuildArgs {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { out: { type: 'string' }, json: { type: 'boolean', default: false } },
  });
  const [cmd, dir] = positionals;
  if (cmd !== 'build' || !dir) throw new Error('用法: pnpm fg build <角色目录> [--out <输出目录>] [--json]');
  return { dir, ...(values.out !== undefined ? { out: values.out } : {}), json: !!values.json };
}
