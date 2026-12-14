import { describe, it, expect } from 'vitest';
import { parseBuildArgs } from '../src/cli-args';

describe('fg build 参数', () => {
  it('解析目录、--out 与 --json', () => {
    expect(parseBuildArgs(['build', 'a'])).toEqual({ dir: 'a', json: false });
    expect(parseBuildArgs(['build', 'a', '--out', 'o', '--json'])).toEqual({ dir: 'a', out: 'o', json: true });
    expect(parseBuildArgs(['build', 'a', '--balance', 'bal-6'])).toEqual({ dir: 'a', json: false, balance: 'bal-6' });
  });
  it('缺目录或命令不对：抛错', () => {
    expect(() => parseBuildArgs(['build'])).toThrow();
    expect(() => parseBuildArgs(['nope', 'a'])).toThrow();
  });
});
