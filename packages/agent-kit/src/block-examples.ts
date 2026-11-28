export interface BlockDoc { block: string; key: string | null; fields: string; example: Record<string, unknown> }

/** 公共打击字段；取值范围抄自 packages/spec/src/schema.ts，字段名由 test/block-examples.test.ts 对照 Schema 验证 */
export const STRIKE_FIELDS = [
  '- `attackParts`：攻击部位，最多 4 个，每个 `{ "from": 骨骼名, "to": 骨骼名或挂点名（如 hand_R_tip）, "radius": 20–400 }`；打击类至少 1 个',
  '- `damage`：≥ 1',
  '- `hitstun`：命中硬直 1–60 帧；`blockstun`：被防硬直 1–40 帧',
  '- `guard`：`high` / `mid` / `low`（上段 / 中段 / 下段）',
  '- `knockdown`：`none` / `soft` / `hard` / `launch`',
  '- `pushback`：0–1500 u；`juggle`：0–6',
  '- `cancel`（可选）：`["special"]`、`["super"]` 或两者',
  '- `invuln`（可选）：`{ "kind": "air" | "all", "frames": ≥ 1 }`',
].join('\n');

/** 8 种积木；示例原样拷自现有角色（spar-pressure、paper-crane、spar-counter）和 spec 测试夹具 EXTRA_MOVES.teleportBehind.def */
export const BLOCK_DOCS: BlockDoc[] = [
  {
    block: 'strike', key: null, fields: '只有公共打击字段。',
    example: { block: 'strike', attackParts: [{ from: 'foreArm_R', to: 'hand_R_tip', radius: 100 }], damage: 45, hitstun: 16, blockstun: 12, guard: 'mid', knockdown: 'none', pushback: 350, juggle: 1, cancel: ['special'] },
  },
  {
    block: 'projectile', key: 'projectile',
    fields: '公共打击字段 + `projectile: { speed: 20–150 u/帧, radius: 50–400, lifetime: 1–120 帧, hits: 1–5, from?: 发射骨骼或挂点 }`。每人场上最多 1 个；前摇 ≥ 10、收招 ≥ 20（校验器检查）。',
    example: { block: 'projectile', attackParts: [], damage: 60, hitstun: 18, blockstun: 14, guard: 'mid', knockdown: 'none', pushback: 400, juggle: 1, projectile: { speed: 55, radius: 140, lifetime: 100, hits: 1, from: 'hand_R_tip' } },
  },
  {
    block: 'rush', key: 'rush',
    fields: '公共打击字段 + `rush: { distance: 500–3000 u, fromFrame: ≥ 1, toFrame: ≥ 1 }`（位移的招式帧区间）。位移期间可以被打。',
    example: { block: 'rush', attackParts: [{ from: 'head', to: 'head_tip', radius: 150 }], damage: 100, hitstun: 20, blockstun: 14, guard: 'mid', knockdown: 'soft', pushback: 600, juggle: 1, rush: { distance: 1600, fromFrame: 4, toFrame: 12 } },
  },
  {
    block: 'anti_air', key: 'antiAir',
    fields: '公共打击字段 + `antiAir: { rise: 0–2000 u }`（上升高度）。无敌帧写在公共字段 `invuln` 里；有无敌帧时收招 ≥ 24。注意字段名是 `antiAir`（驼峰），积木名是 `anti_air`。',
    example: { block: 'anti_air', attackParts: [{ from: 'foreArm_R', to: 'hand_R_tip', radius: 140 }], damage: 110, hitstun: 20, blockstun: 12, guard: 'mid', knockdown: 'hard', pushback: 300, juggle: 2, invuln: { kind: 'air', frames: 8 }, antiAir: { rise: 900 } },
  },
  {
    block: 'counter', key: 'counter',
    fields: '公共打击字段 + `counter: { from: ≥ 1, to: ≥ 1 }`（当身窗口，招式帧号）。当身落空时收招 ≥ 20。',
    example: { block: 'counter', attackParts: [{ from: 'foreArm_R', to: 'hand_R_tip', radius: 130 }], damage: 120, hitstun: 24, blockstun: 14, guard: 'mid', knockdown: 'soft', pushback: 450, juggle: 1, counter: { from: 2, to: 10 } },
  },
  {
    block: 'command_grab', key: 'grab',
    fields: '不写打击字段（写了只能是固定值）；`damage: ≥ 1`，`grab: { range: 500–1200 u }`。前摇 ≥ 6，落空收招 ≥ 30，不能投空中的对手。注意字段名是 `grab`。',
    example: { block: 'command_grab', damage: 150, grab: { range: 800 } },
  },
  {
    block: 'teleport', key: 'teleport',
    fields: '不写打击字段；`teleport: { anchor: "self" | "opponent", offset: −3000–3000 u }`。没有攻击判定，出现后 ≥ 12 帧硬直。',
    example: { block: 'teleport', attackParts: [], hitstun: 1, blockstun: 1, guard: 'mid', knockdown: 'none', pushback: 0, juggle: 0, damage: 0, teleport: { anchor: 'opponent', offset: 900 } },
  },
  {
    block: 'buff', key: 'buff',
    fields: '不写打击字段；`buff: { kind: "damage" | "defense", pct: 101–120, duration: 1–300 帧 }`。同时只能有一个增益。',
    example: { block: 'buff', buff: { kind: 'damage', pct: 115, duration: 240 } },
  },
];

export function blocksText(): string {
  return [
    '每个招式在 `moves.json` 的 `moves.<槽位>` 下，用 `block` 选积木。打击类积木（strike、projectile、rush、anti_air、counter）都要写下面的公共打击字段，再加各自的专属字段；非打击积木（command_grab、teleport、buff）不写打击字段。帧数（前摇、生效、收招）不写在这里，由 `build.py` 里 `kit.make_action` 的动作决定，校验器按 `balance` 分节的公式检查最小帧数。',
    '## 公共打击字段',
    STRIKE_FIELDS,
    ...BLOCK_DOCS.map(b => `### ${b.block}\n\n${b.fields}\n\n最小示例（来自现有角色，能通过校验）：\n\n\`\`\`json\n${JSON.stringify(b.example, null, 2)}\n\`\`\``),
  ].join('\n\n');
}
