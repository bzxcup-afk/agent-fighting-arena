import { ACTIVE_BALANCE, moveDefSchema, type BalanceParams } from '@arena/spec';

export interface BlockDoc { block: string; key: string | null; fields: string; example: Record<string, unknown> }

// ---- 取值范围直接从 zod Schema 读，平衡限值从 ACTIVE_BALANCE 读：文档不手抄数字，改了代码文档跟着变 ----
type Z = { _def: { innerType?: Z; checks?: { kind: string; value: number }[]; type?: Z; maxLength?: { value: number } }; shape?: Record<string, Z>; options?: string[] };
const unwrap = (z: Z): Z => (z._def.innerType ? unwrap(z._def.innerType) : z);
const shapeOf = (block: string): Record<string, Z> =>
  (moveDefSchema.options.find(o => o.shape.block.value === block)!.shape as unknown) as Record<string, Z>;
const field = (block: string, ...path: string[]): Z => path.reduce<Z>((z, k) => unwrap(unwrap(z).shape![k]!), { _def: {}, shape: shapeOf(block) } as Z);
/** 整数字段的范围："a–b"、"≥ a" 或 "≤ b" */
export function range(z: Z): string {
  const c = unwrap(z)._def.checks ?? [];
  const min = c.find(x => x.kind === 'min')?.value;
  const max = c.find(x => x.kind === 'max')?.value;
  return min !== undefined && max !== undefined ? `${min}–${max}` : min !== undefined ? `≥ ${min}` : max !== undefined ? `≤ ${max}` : '整数';
}
const opts = (z: Z) => (unwrap(z).options ?? []).map(o => `\`${o}\``).join(' / ');
/** 写在代码段里面的枚举：`"a" | "b"`（不能再嵌反引号） */
const optsIn = (z: Z) => (unwrap(z).options ?? []).map(o => `"${o}"`).join(' | ');
const S = (...p: string[]) => field('strike', ...p);
const parts = unwrap(shapeOf('strike').attackParts!);
const radius = unwrap(parts._def.type!).shape!.radius!;

/** 公共打击字段（限值取自 bal：工作区固定的平衡版本） */
export const strikeFields = ({ limits: L }: BalanceParams = ACTIVE_BALANCE): string => [
  `- \`attackParts\`：攻击部位，最多 ${parts._def.maxLength!.value} 个，每个 \`{ "from": 骨骼名, "to": 骨骼名或挂点名（如 hand_R_tip）, "radius": ${range(radius)} }\`；打击类至少 1 个`,
  `- \`damage\`：${range(S('damage'))}；上限按槽位：普通技（5L/5H/2L/j.H）≤ ${L.maxDamage.normal}，必杀（5SP/6SP/2SP）≤ ${L.maxDamage.special}，超必杀 ≤ ${L.maxDamage.super}`,
  `- \`hitstun\`：${range(S('hitstun'))}（命中硬直，帧）；\`blockstun\`：${range(S('blockstun'))}（被防硬直，帧）`,
  `- \`guard\`：${opts(S('guard'))}（上段 / 中段 / 下段）；j.H 必须是 \`high\``,
  `- \`knockdown\`：${opts(S('knockdown'))}`,
  `- \`pushback\`：${range(S('pushback'))}（u）；\`juggle\`：${range(S('juggle'))}`,
  '- `cancel`（可选）：`["special"]`、`["super"]` 或两者；只有普通技可以取消成必杀，超必杀不能再取消，对空技不能取消',
  `- \`invuln\`（可选）：\`{ "kind": ${optsIn(field('strike', 'invuln', 'kind'))}, "frames": ${range(field('strike', 'invuln', 'frames'))} }\`；只有 anti_air 积木或超必杀可以带，frames ≤ 前摇 + 2（anti_air）/ ≤ 前摇（超必杀）`,
  `- 普通技（5L/5H/2L/j.H）只能用 \`strike\`；全部招式的成本合计 ≤ ${L.budget}（预算）`,
].join('\n');

const P = (...p: string[]) => field('projectile', 'projectile', ...p);
const R = (...p: string[]) => field('rush', 'rush', ...p);
const C = (...p: string[]) => field('counter', 'counter', ...p);
const T = (...p: string[]) => field('teleport', 'teleport', ...p);
const B = (...p: string[]) => field('buff', 'buff', ...p);

/** 8 种积木；示例原样拷自现有角色（spar-pressure、paper-crane、spar-counter）和 spec 测试夹具 EXTRA_MOVES.teleportBehind.def */
export const blockDocs = ({ limits: L }: BalanceParams = ACTIVE_BALANCE): BlockDoc[] => [
  {
    block: 'strike', key: null, fields: '只有公共打击字段。',
    example: { block: 'strike', attackParts: [{ from: 'foreArm_R', to: 'hand_R_tip', radius: 100 }], damage: 45, hitstun: 16, blockstun: 12, guard: 'mid', knockdown: 'none', pushback: 350, juggle: 1, cancel: ['special'] },
  },
  {
    block: 'projectile', key: 'projectile',
    fields: `公共打击字段 + \`projectile: { speed: ${range(P('speed'))} u/帧, radius: ${range(P('radius'))}, lifetime: ${range(P('lifetime'))} 帧, hits: ${range(P('hits'))}, from?: 发射骨骼或挂点 }\`。每人场上最多 1 个；前摇 ≥ ${L.projectile.minStartup}、收招 ≥ ${L.projectile.minRecovery}；动作里要有 spawn 标记，且落在生效段内。`,
    example: { block: 'projectile', attackParts: [], damage: 60, hitstun: 18, blockstun: 14, guard: 'mid', knockdown: 'none', pushback: 400, juggle: 1, projectile: { speed: 55, radius: 140, lifetime: 100, hits: 1, from: 'hand_R_tip' } },
  },
  {
    block: 'rush', key: 'rush',
    fields: `公共打击字段 + \`rush: { distance: ${range(R('distance'))} u, fromFrame: ${range(R('fromFrame'))}, toFrame: ${range(R('toFrame'))} }\`（位移的招式帧区间）。要求 fromFrame ≤ toFrame ≤ 前摇 + 生效，且每帧位移 distance ÷ (toFrame − fromFrame + 1) ≤ ${L.maxRushPerFrame} u。位移期间可以被打。`,
    example: { block: 'rush', attackParts: [{ from: 'head', to: 'head_tip', radius: 150 }], damage: 100, hitstun: 20, blockstun: 14, guard: 'mid', knockdown: 'soft', pushback: 600, juggle: 1, rush: { distance: 1600, fromFrame: 4, toFrame: 12 } },
  },
  {
    block: 'anti_air', key: 'antiAir',
    fields: `公共打击字段 + \`antiAir: { rise: ${range(field('anti_air', 'antiAir', 'rise'))} u }\`（上升高度）。无敌帧写在公共字段 \`invuln\` 里（frames ≤ 前摇 + 2）；有无敌帧时收招 ≥ ${L.invulnRecovery}；不能取消。注意字段名是 \`antiAir\`（驼峰），积木名是 \`anti_air\`。`,
    example: { block: 'anti_air', attackParts: [{ from: 'foreArm_R', to: 'hand_R_tip', radius: 140 }], damage: 110, hitstun: 20, blockstun: 12, guard: 'mid', knockdown: 'hard', pushback: 300, juggle: 2, invuln: { kind: 'air', frames: 8 }, antiAir: { rise: 900 } },
  },
  {
    block: 'counter', key: 'counter',
    fields: `公共打击字段 + \`counter: { from: ${range(C('from'))}, to: ${range(C('to'))} }\`（当身窗口，招式帧号）。要求 from ≤ to ≤ 前摇（窗口落在前摇内），窗口 ≤ ${L.counter.maxWindow} 帧；当身落空时收招 ≥ ${L.counter.minRecovery}。`,
    example: { block: 'counter', attackParts: [{ from: 'foreArm_R', to: 'hand_R_tip', radius: 130 }], damage: 120, hitstun: 24, blockstun: 14, guard: 'mid', knockdown: 'soft', pushback: 450, juggle: 1, counter: { from: 2, to: 10 } },
  },
  {
    block: 'command_grab', key: 'grab',
    fields: `不写打击字段（写了只能是固定值）；\`damage: ${range(field('command_grab', 'damage'))}\`，\`grab: { range: ${range(field('command_grab', 'grab', 'range'))} u }\`。前摇 ≥ ${L.commandGrab.minStartup}，落空收招 ≥ ${L.commandGrab.minRecovery}，不能投空中的对手。注意字段名是 \`grab\`。`,
    example: { block: 'command_grab', damage: 150, grab: { range: 800 } },
  },
  {
    block: 'teleport', key: 'teleport',
    fields: `不写打击字段；\`teleport: { anchor: ${optsIn(T('anchor'))}, offset: ${range(T('offset'))} u }\`。相对对手时 |offset| ≥ ${L.teleport.minOpponentOffset}，相对自己时 |offset| ≥ ${L.teleport.minSelfOffset}；没有攻击判定，出现后收招 ≥ ${L.teleport.minRecovery} 帧。`,
    example: { block: 'teleport', attackParts: [], hitstun: 1, blockstun: 1, guard: 'mid', knockdown: 'none', pushback: 0, juggle: 0, damage: 0, teleport: { anchor: 'opponent', offset: 900 } },
  },
  {
    block: 'buff', key: 'buff',
    fields: `不写打击字段；\`buff: { kind: ${optsIn(B('kind'))}, pct: ${range(B('pct'))}, duration: ${range(B('duration'))} 帧 }\`。同时只能有一个增益。`,
    example: { block: 'buff', buff: { kind: 'damage', pct: 115, duration: 240 } },
  },
];

export const STRIKE_FIELDS = strikeFields();
export const BLOCK_DOCS: BlockDoc[] = blockDocs();

export function blocksText(bal: BalanceParams = ACTIVE_BALANCE): string {
  return [
    `每个招式在 \`moves.json\` 的 \`moves.<槽位>\` 下，用 \`block\` 选积木。打击类积木（strike、projectile、rush、anti_air、counter）都要写下面的公共打击字段，再加各自的专属字段；非打击积木（command_grab、teleport、buff）不写打击字段。帧数（前摇、生效、收招）不写在这里，由 \`build.py\` 里 \`kit.make_action\` 的动作决定，校验器按 \`balance\` 分节的公式检查最小帧数。下面的数字取自平衡版本 ${bal.version} 和角色协议 Schema。`,
    '## 公共打击字段',
    strikeFields(bal),
    ...blockDocs(bal).map(b => `### ${b.block}\n\n${b.fields}\n\n最小示例（来自现有角色，能通过校验）：\n\n\`\`\`json\n${JSON.stringify(b.example, null, 2)}\n\`\`\``),
  ].join('\n\n');
}
