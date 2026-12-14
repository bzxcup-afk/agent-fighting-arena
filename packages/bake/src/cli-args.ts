import { parseArgs } from 'node:util';

export interface BuildArgs { dir: string; out?: string; json: boolean; /** 校验用的平衡版本（缺省为当前生效版本）；战役工作区固定它 */ balance?: string }

export function parseBuildArgs(argv: string[]): BuildArgs {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { out: { type: 'string' }, json: { type: 'boolean', default: false }, balance: { type: 'string' } },
  });
  const [cmd, dir] = positionals;
  if (cmd !== 'build' || !dir) throw new Error('用法: pnpm fg build <角色目录> [--out <输出目录>] [--json] [--balance bal-X]');
  return { dir, ...(values.out !== undefined ? { out: values.out } : {}), json: !!values.json, ...(values.balance !== undefined ? { balance: values.balance } : {}) };
}
