// packages/bake/test/paper-crane-moves.test.ts
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { movesFileSchema } from '@arena/spec';

const moves = movesFileSchema.parse(JSON.parse(readFileSync(new URL('../../../fighters/paper-crane/moves.json', import.meta.url), 'utf8')));

describe('纸鹤的扫腿（6SP）', () => {
  it('下段、硬倒地的打击招，打击部位是右脚；不能取消', () => {
    const m = moves.moves['6SP'];
    expect(m).toBeDefined();
    expect(m).toMatchObject({ block: 'strike', guard: 'low', knockdown: 'hard', damage: 60 });
    expect(m!.attackParts?.[0]).toMatchObject({ from: 'shin_R', to: 'foot_R_tip' });
    expect((m as { cancel?: string[] }).cancel ?? []).toEqual([]);
  });
  it('原有 7 个招式不变', () => {
    expect(Object.keys(moves.moves).sort()).toEqual(['2L', '2SP', '5H', '5L', '5SP', '6SP', 'j.H', 'super']);
    expect(moves.moves['2L']).toMatchObject({ damage: 30, guard: 'low', knockdown: 'none' });
    expect(moves.moves['2SP']).toMatchObject({ damage: 110, knockdown: 'hard' });
  });
});
