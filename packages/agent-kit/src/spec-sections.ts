import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { skeletonEnv } from '@arena/bake/blender';
import { SKELETON, SKELETON_V2, type SkeletonSpec } from '@arena/bake/skeleton';
import { JOINT_LIMITS, VISUAL_LIMITS } from '@arena/bake/visual';
import { ACTIVE_BALANCE, type BalanceParams } from '@arena/spec';
import { blocksText } from './block-examples';
import { KitError } from './errors';

const SPEC = 'docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md';
const EXAMPLE = 'packages/agent-kit/examples/ember-monk';

type Source = { headings: string[] } | { gen: (repo: string, bal: BalanceParams) => string };
const DEFS: { id: string; title: string; src: Source }[] = [
  { id: 'rules', title: '擂台规则（rules-0.9.1）：时间与坐标、输入（含中跳、推防、起身）、公共动作、帧结构与判定、防御与推防、命中与反击、倒地与起身、能量槽', src: { headings: ['## 3.'] } },
  { id: 'pack', title: '角色包：目录结构、moves.json 与动画的约定、烘焙、机制积木', src: { headings: ['### 4.1', '### 4.2', '### 4.3', '### 4.4', '### 4.8'] } },
  { id: 'blocks', title: '机制积木：每种积木的 JSON 字段、取值范围和最小示例', src: { gen: (_repo, bal) => blocksText(bal) } },
  { id: 'blender', title: '外形与动作（Blender）的要求', src: { gen: blenderDoc } },
  { id: 'motion', title: '让动作好看：表现力指引与可粘贴的 pose 辅助函数', src: { gen: motion } },
  { id: 'fx', title: '特效 fx.json：发射器风格、电弧、光源、自发光、飞行道具光效，附克制 / 火焰 / 雷电范例', src: { gen: fx } },
  { id: 'validator', title: '校验器的输出格式', src: { gen: repo => extract(spec(repo), '### 4.7') + '\n\n报告字段（arena_build 返回的 validation）：\n\n- ok：是否通过；errors：问题列表，每项含 path（字段路径）、actual（实际值）、allowed（允许范围）、hint（修改建议，可选）；\n- costs：逐招成本；total：总成本；budget：预算；\n- minFrames：各槽位按当前伤害和 L_eff 算出的最小前摇与后摇帧数；\n- projectileBase：各飞行道具的基准前摇、基准收招，以及本招低于基准、按每帧 4 点算出的买回点数（buy）；\n- balanceVersion：生效的平衡版本。' } },
  { id: 'balance', title: '平衡：最小帧数公式、预算、飞行道具与对空计价、当前生效的平衡版本', src: { gen: (repo, bal) => extract(spec(repo), '## 5.') + '\n\n## 本工作区使用的平衡版本\n\n校验、构建、报名都按下面这份参数；与上文“当前生效版本”的说明不同时，以这份为准。\n\n```json\n' + JSON.stringify({ version: bal.version, budget: bal.limits.budget, limits: bal.limits, cost: bal.cost }, null, 2) + '\n```' } },
  { id: 'ai', title: '战斗 AI（brain.js）：接口、观测、沙箱与预算、策略旋钮', src: { gen: ai } },
  { id: 'skeleton', title: skeletonTitle(SKELETON), src: { gen: skeleton } },
  { id: 'kit', title: 'arena_kit（build.py 里的 kit）的公开函数', src: { gen: kitApi } },
  { id: 'examples', title: '动作写法范例 ember-monk 的 build.py 与 fx.json（站姿函数 + 局部覆盖 + 缓动 + 锁脚；不含招式表）', src: { gen: examples } },
  { id: 'looks', title: '外形写法范例：布衣（蒙皮衣物积木）与硬壳（刚性部件）', src: { gen: looks } },
];
export const SPEC_SECTIONS = DEFS.map(({ id, title }) => ({ id, title }));

const spec = (repo: string) => readFileSync(join(repo, SPEC), 'utf8');

/** 克制系放在最前：范例会被模仿 */
const FX_EXAMPLES = [
  ['restrained', '克制系（推荐的起点）：只用 glow 与分材质光晕，画面干净易读'],
  ['flame', '火焰系：flame + smoke、橙色 fire 光源、拳头 ramp 自发光、火球尾烟与光源'],
  ['electric', '雷电系：electric 粒子、手臂电弧、命中向对手放电、蓝白 burst 命中光源、雷球电火花'],
] as const;

function fx(repo: string): string {
  const json = (f: string) => '```json\n' + readFileSync(f, 'utf8').trim() + '\n```';
  const out = [extract(spec(repo), '### 4.6'), '', '## 范例', '', '范例里的材质名 core_energy（发光核心）、trim_gold（镶边）、eye（眼睛）要在 build.py 里建同名材质；也可以换成自己的名字，和 fx.json 一致即可。', ''];
  for (const [id, desc] of FX_EXAMPLES) out.push(`### ${desc}`, '', json(join(repo, 'packages/agent-kit/examples/fx', `${id}.fx.json`)), '');
  out.push('### ember-monk/fx.json（基础写法：发射器与拖尾）', '', json(join(repo, EXAMPLE, 'fx.json')));
  return out.join('\n');
}

/** 取出以 heading 开头的那一节，直到同级或更高级的下一个标题 */
export function extract(md: string, heading: string): string {
  const lines = md.split(/\r?\n/);
  const level = heading.indexOf(' ');
  const start = lines.findIndex(l => l.startsWith(heading));
  if (start < 0) throw new Error(`spec 里找不到标题 ${heading}`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const m = /^(#+) /.exec(lines[i]!);
    if (m && m[1]!.length <= level) { end = i; break; }
  }
  return lines.slice(start, end).join('\n').trim();
}

function skeletonTitle(spec: SkeletonSpec): string {
  const optional = spec.bones.filter(b => b.group).length;
  return `标准骨架：${spec.bones.length - optional} 根骨骼 + ${optional} 根可选骨骼、父子关系、坐标约定`;
}

function v2Enabled(): boolean {
  return skeletonEnv().ARENA_SKELETON === SKELETON_V2.id;
}

function skeleton(repo: string): string {
  const s = JSON.parse(readFileSync(join(repo, 'packages/blender-kit/skeleton.json'), 'utf8')) as { id: string; units: string; up: string; forward: string; left: string; bones: { name: string; parent: string | null; head: number[]; tail: number[]; group?: string }[] };
  const rows = s.bones.map(b => `| ${b.name} | ${b.parent ?? '—'} | ${b.head.join(', ')} | ${b.tail.join(', ')} | ${b.group ? `可选（${b.group}）` : ''} |`);
  const legacy = [`骨架 ${s.id}，单位 ${s.units}；上 ${s.up}，前 ${s.forward}，左 ${s.left}。骨架是锁定的：不能增删骨骼、不能直接改骨骼位置；体型只能通过 manifest.json 的 body 改（见 pack 节 4.8），下表是标准体型。标"可选"的骨骼只在 body.wings / body.tail 为 true 时出现，且必须整组出现。`, '', '| 骨骼 | 父骨骼 | 头部 | 尾部 | 可选 |', '|---|---|---|---|---|', ...rows].join('\n');
  if (!v2Enabled()) return legacy;
  const v2: typeof s = JSON.parse(readFileSync(join(repo, 'packages/blender-kit/skeleton-v2.json'), 'utf8'));
  const changed = v2.bones.filter(b => s.bones.find(old => old.name === b.name)?.parent !== b.parent);
  return [
    `当前启用 ${v2.id}。下表保留 v1 基准，v2 新增骨骼及改挂父骨见末表。旧脚本无需指定版本。`,
    '', legacy, '', `## ${v2.id} 差异（${v2.units}，上 ${v2.up}，前 ${v2.forward}，左 ${v2.left}）`,
    '角度相对父骨。锁骨 pitch 绕左 +X、右 −X，yaw 绕 +Z。前脚掌 pitch 绕 −Y，正值上抬。',
    `${JOINT_LIMITS.clavicle}。${JOINT_LIMITS.toe}。越界或缺骨会导致构建失败。`,
    '', '| 骨骼 | 父骨骼 | 头部 | 尾部 |', '|---|---|---|---|',
    ...changed.map(b => `| ${b.name} | ${b.parent} | ${b.head.join(', ')} | ${b.tail.join(', ')} |`),
  ].join('\n');
}

function kitApi(repo: string): string {
  const dir = join(repo, 'packages/blender-kit/arena_kit');
  const out: string[] = ['在 build.py 里直接用全局变量 `kit`（就是 arena_kit），不需要 import。', ''];
  const init = readFileSync(join(dir, '__init__.py'), 'utf8');
  out.push('公开名字：', '```', ...init.replace(/\(\s*([^()]+)\)/g, (_, names: string) => '(' + names.replace(/\s+/g, ' ') + ')').split(/\r?\n/).filter(l => l.startsWith('from .')), '```', '');
  for (const f of readdirSync(dir).filter(f => f.endsWith('.py') && f !== '__init__.py' && f !== 'state.py').sort()) {
    const src = readFileSync(join(dir, f), 'utf8');
    for (const m of src.matchAll(/^def ([a-z]\w*)\(([\s\S]*?)\):\s*\r?\n\s+"""([\s\S]*?)"""/gm)) {
      out.push(`### kit.${m[1]}(${m[2]!.replace(/\s+/g, ' ').trim()})`, '', m[3]!.trim(), '');
    }
  }
  const partsSrc = readFileSync(join(dir, 'parts.py'), 'utf8');
  const defaultsSrc = readFileSync(join(dir, 'defaults.py'), 'utf8');
  const grabConst = (src: string, name: string) => {
    const m = new RegExp(`^${name}\\s*=\\s*[\\s\\S]*?(?=\\r?\\n\\r?\\n|\\r?\\n[A-Za-z_#])`, 'm').exec(src);
    return m ? m[0].trim() : '';
  };
  const consts = [
    grabConst(partsSrc, 'SHAPES'),
    grabConst(defaultsSrc, 'COMMON'),
    grabConst(defaultsSrc, 'ARMS_GUARD'),
    grabConst(defaultsSrc, 'STANCE'),
    grabConst(defaultsSrc, 'CROUCH'),
    grabConst(defaultsSrc, 'DEFAULT_ACTIONS'),
  ].filter(Boolean);
  out.push('## 常量', '', '```python', ...consts, '```', '');
  return out.join('\n');
}

function blenderDoc(repo: string): string {
  const [hLo, hHi] = VISUAL_LIMITS.heightRatio;
  return [
    extract(spec(repo), '### 4.5'),
    '## 外形检查限值（`packages/bake/src/visual.ts`）',
    `- 三角面总数上限（\`maxTriangles\`）：≤ ${VISUAL_LIMITS.maxTriangles}`,
    `- 贴图数量上限（\`maxTextures\`）：≤ ${VISUAL_LIMITS.maxTextures}`,
    `- 单张贴图尺寸上限（\`maxTextureSize\`）：≤ ${VISUAL_LIMITS.maxTextureSize}`,
    `- 站立身高比例（\`heightRatio\`）：${VISUAL_LIMITS.heightRatio}（相对站立受击区 1700 mm，即 ${hLo * 1700}–${hHi * 1700} mm）`,
    `- 包围盒宽度上限（\`maxWidthRatio\`）：${VISUAL_LIMITS.maxWidthRatio}（相对受击区宽度 600 mm，即 ≤ ${VISUAL_LIMITS.maxWidthRatio * 600} mm）`,
    `- 躯干主体最小不透明度（\`minTorsoAlpha\`）：≥ ${VISUAL_LIMITS.minTorsoAlpha}`,
    `- 骨盆水平偏移上限（\`maxRootOffset\`）：≤ ${VISUAL_LIMITS.maxRootOffset} u`,
    `- 标准骨架静止姿态容差（\`restTolerance\`）：≤ ${VISUAL_LIMITS.restTolerance} m`,
  ].join('\n');
}

function motion(repo: string): string {
  const dir = join(repo, 'packages/agent-kit/examples');
  return readFileSync(join(dir, 'motion-guide.md'), 'utf8').replace('{{POSE_HELPERS}}', () => readFileSync(join(dir, 'pose-helpers.py'), 'utf8').trim()).trim();
}

/** 只给动作写法，不给招式表和设计说明：S1 两个参赛角色的槽位与机制几乎照搬了范例，见 docs/eval/2026-12-04-design-diversity.md */
export const EXAMPLES_NOTE = [
  '这是**动作写法**的范例：看它怎么用站姿函数派生关键帧、怎么做局部覆盖、缓动和锁脚。它的招式表（moves.json）和设计说明不提供——招式布局、机制和数值请按你自己的角色来设计，不要照搬范例里的招式和动作名。',
  '',
  '设计上的自由：',
  '- 必杀槽位 `5SP` / `6SP` / `2SP` 没有固定含义：放什么积木、打什么距离都由你定；可以空着，把省下的点数给别的招式。',
  '- "飞行道具 + 无敌对空升龙"是已有角色里最常见的布局，不是必选项。投技为核心、贴身连段、突进压制、当身反击、无飞行道具的纯近战……都可以，选和你的角色设定、体型相符的打法。',
  '- 各积木的字段和最小写法见 `blocks` 分节；`arena_scaffold_fighter` 生成的 4 个普通技是一份能通过校验的 moves.json 起点。',
].join('\n');

function examples(repo: string): string {
  const d = join(repo, EXAMPLE);
  const files = ['build.py', 'fx.json']
    .map(f => `## ember-monk/${f}\n\n\`\`\`${f.endsWith('.py') ? 'python' : 'json'}\n${readFileSync(join(d, f), 'utf8').trim()}\n\`\`\``);
  return [EXAMPLES_NOTE, ...files].join('\n\n');
}

export const LOOKS_NOTE = [
  '两份外形写法范例，只示范技法，不是成品角色。两种都可以，按角色设定选用或混搭，并接上自己为 moves.json 制作的招式动作。',
  '- **布衣**：袖子、裤管和下摆用 `kit.add_sleeve` / `kit.add_skirt`，跨关节连续变形。躯干、头、手脚仍用 `kit.add_part`。布纹和缝线用 `kit.texture` / `kit.normal_texture` 生成，再接到 `kit.material`。',
  '- **硬壳**：全部用 `kit.add_part`，把甲片的接缝留在关节上。用 bpy 添加倒角、细分后，调用 `kit.apply_modifiers` 才能导出。',
  `贴图要配 UV。衣物积木自带 UV，\`kit.add_part\` 可传 \`uv='box'\`、\`'cylinder'\` 或 \`'sphere'\`。全角色最多 ${VISUAL_LIMITS.maxTextures} 张贴图，每张最大 ${VISUAL_LIMITS.maxTextureSize}²，三角面合计 ≤ ${VISUAL_LIMITS.maxTriangles}。`,
  '衣物积木、贴图和修改器只影响外观。衣物网格也计入部件数和三角面上限。',
].join('\n');

function looks(repo: string): string {
  const d = join(repo, 'packages/agent-kit/examples/looks');
  const files = ['robe.py', 'armor.py'].map(f => `## looks/${f}\n\n\`\`\`python\n${readFileSync(join(d, f), 'utf8').trim()}\n\`\`\``);
  return [LOOKS_NOTE, ...files].join('\n\n');
}

export const SKELETON_PATH = resolve(import.meta.dirname, '../examples/brain-skeleton.js');

function ai(repo: string): string {
  const types = readFileSync(join(repo, 'packages/ai-runtime/src/types.ts'), 'utf8').trim();
  return [
    extract(spec(repo), '## 6.'),
    '## 接口类型（packages/ai-runtime/src/types.ts 原文）',
    '`init(info)` 收到 `GameInfo`；`decide(obs, memory, strategy, rng)` 收到 `Observation`。',
    '```ts\n' + types + '\n```',
    '## rng',
    '`rng` 是对象，不是函数：`rng.next()` 返回 [0, 1) 的小数，`rng.int(n)` 返回 0 到 n−1 的整数，`rng.chance(p)` 以概率 p 返回 true。同一个种子得到同一串数，比赛可以复现。`Math.random` 也被换成了同一个带种子的生成器；`Date` 和 `performance` 不存在。',
    '## 最小 brain.js 骨架',
    '下面这份能直接放进角色目录当 `brain.js` 用，也能当起点改（它经过测试：在沙箱里打完整场无异常）。',
    '```js\n' + readFileSync(SKELETON_PATH, 'utf8').trim() + '\n```',
  ].join('\n\n');
}

export function getSpec(repoRoot: string, section?: string, bal: BalanceParams = ACTIVE_BALANCE): { sections: { id: string; title: string }[] } | { id: string; title: string; text: string } {
  const title = (d: { id: string; title: string }) => d.id === 'skeleton' && v2Enabled()
    ? skeletonTitle(SKELETON_V2) + '（当前 ' + SKELETON_V2.id + '，含 v1 基准）' : d.title;
  if (section === undefined || section === '') return { sections: SPEC_SECTIONS.map(d => ({ ...d, title: title(d) })) };
  const d = DEFS.find(x => x.id === section);
  if (!d) throw new KitError('not_found', `没有分节 ${section}；可选：${DEFS.map(x => x.id).join('、')}`);
  const text = 'headings' in d.src ? d.src.headings.map(h => extract(spec(repoRoot), h)).join('\n\n') : d.src.gen(repoRoot, bal);
  return { id: d.id, title: title(d), text };
}
