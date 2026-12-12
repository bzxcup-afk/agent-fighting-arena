import { bodyStats, STANDARD_BODY, type Body, type RestPose, type VisualProfile } from '@arena/spec';
import { scaleSkeleton } from './body-skeleton';
import { Accessor, getBounds, type Node } from '@gltf-transform/core';
import type { ValidationError } from '@arena/spec';
import { COMMON_ACTIONS, type AnimMeta } from './anim';
import { frameTime, sampleWorld, type Rig } from './gltf';
import { qmul, qrot, type Q } from './math';
import { SKELETON, SKELETON_V2, toGltf } from './skeleton';

export const VISUAL_LIMITS = {
  maxTriangles: 20000,
  maxTextures: 4,
  maxTextureSize: 2048,
  maxDecorBones: 0,
  /** 包围盒高度 / 站立受击区高度 1700 */
  heightRatio: [0.8, 1.4] as const,
  /** 包围盒宽度（X）/ 受击区宽度 600，只限上限 */
  maxWidthRatio: 1.4,
  minTorsoAlpha: 0.7,
  maxRootOffset: 300,
  restTolerance: 0.002,
};
export type VisualLimits = typeof VISUAL_LIMITS;
/** 高精定制角色的上限，与 arena_kit/export.py、decor.py 同步。 */
export const SHOWCASE_LIMITS: VisualLimits = {
  ...VISUAL_LIMITS, maxTriangles: 120000, maxTextures: 24, maxTextureSize: 4096, maxDecorBones: 96,
};
export const limitsFor = (profile: VisualProfile): VisualLimits => profile === 'showcase' ? SHOWCASE_LIMITS : VISUAL_LIMITS;
export const DECOR_BONE = /^decor_[a-z0-9]+(?:_[a-z0-9]+)*_[1-9][0-9]*$/;
const TORSO = new Set(['pelvis', 'spine', 'chest']);
// 翅膀、尾巴两组骨骼：挂在上面的部件不进受击框，不量身体包围盒
const APPENDAGE = new Set(SKELETON.bones.filter(x => x.group).map(x => x.name));
const DEFORM = new Set(SKELETON_V2.bones.filter(b => b.deform).map(b => b.name));

function triangles(n: Node): number {
  let t = 0;
  for (const p of n.getMesh()?.listPrimitives() ?? []) {
    const idx = p.getIndices();
    const count = idx ? idx.getCount() : p.getAttribute('POSITION')?.getCount() ?? 0;
    t += Math.floor(count / 3);
  }
  return t;
}

/** 网格在本地坐标下的包围体积（用于找"躯干主体"，不受三角面数影响） */
function volume(n: Node): number {
  let v = 0;
  for (const p of n.getMesh()?.listPrimitives() ?? []) {
    const pos = p.getAttribute('POSITION');
    if (!pos) continue;
    const lo = pos.getMin([0, 0, 0]), hi = pos.getMax([0, 0, 0]);
    v = Math.max(v, (hi[0]! - lo[0]!) * (hi[1]! - lo[1]!) * (hi[2]! - lo[2]!));
  }
  return v;
}

/** torso：有顶点实际加权到躯干骨；appendage：实际加权的骨骼都在翅膀、尾巴或装饰链上 */
type SkinCheck = { torso: boolean; appendage: boolean } | { actual: unknown; allowed: string };

const unsignedSkinComponent = (accessor: Accessor): boolean => {
  const type = accessor.getComponentType();
  return type === Accessor.ComponentType.UNSIGNED_BYTE || type === Accessor.ComponentType.UNSIGNED_SHORT;
};

function checkSkin(node: Node, standardJoints: ReadonlySet<Node>, decorJoints: ReadonlySet<Node>): SkinCheck {
  const joints = node.getSkin()!.listJoints();
  const bad = joints.filter(joint => !standardJoints.has(joint) && !decorJoints.has(joint));
  if (bad.length) {
    return {
      actual: bad.map(joint => joint.getName()),
      allowed: '蒙皮只能绑本角色场景里的标准骨骼（翅膀、尾巴要在 manifest.json 的 body 里启用；decor_* 装饰骨只在 visualProfile 为 showcase 时可用）',
    };
  }

  const indices: number[] = [], weights: number[] = [];
  let torso = false, appendage = true;
  for (const [primitive, p] of node.getMesh()!.listPrimitives().entries()) {
    const additional = p.listSemantics().find(s => /^(JOINTS|WEIGHTS)_(?!0$)\d+$/.test(s));
    if (additional) return { actual: additional, allowed: '每个顶点最多受 4 根骨骼影响' };

    const j = p.getAttribute('JOINTS_0');
    const w = p.getAttribute('WEIGHTS_0');
    const vertices = p.getAttribute('POSITION')?.getCount();
    if (!j || !w || !vertices || j.getType() !== 'VEC4' || w.getType() !== 'VEC4'
      || j.getCount() !== vertices || w.getCount() !== vertices) {
      return { actual: '第 ' + primitive + ' 个图元的蒙皮属性缺失或尺寸错误', allowed: '每个顶点需要一组 VEC4 JOINTS_0 和 WEIGHTS_0' };
    }
    const validWeights = w.getNormalized()
      ? unsignedSkinComponent(w)
      : w.getComponentType() === Accessor.ComponentType.FLOAT;
    if (!unsignedSkinComponent(j) || j.getNormalized() || !validWeights) {
      return { actual: '第 ' + primitive + ' 个图元的蒙皮属性类型不符', allowed: '关节下标使用无符号字节或短整数，权重使用浮点或归一化的无符号字节或短整数' };
    }

    for (let v = 0; v < vertices; v++) {
      j.getElement(v, indices);
      w.getElement(v, weights);
      if (indices.some(index => index >= joints.length)) {
        return { actual: '第 ' + v + ' 个顶点含越界关节下标', allowed: '关节下标必须指向该蒙皮的关节表' };
      }
      const sum = weights.reduce((total, weight) => total + weight, 0);
      if (weights.some(weight => !Number.isFinite(weight) || weight < 0 || weight > 1) || Math.abs(sum - 1) > 0.01) {
        return { actual: '第 ' + v + ' 个顶点的权重为 ' + weights.join(', '), allowed: '每个蒙皮权重必须在 0–1 之间，且每个顶点的权重和必须为 1' };
      }
      // Blender 可以把整套骨架列为关节，只有实际参与变形的躯干骨才算。
      for (const [i, weight] of weights.entries()) {
        if (weight <= 0) continue;
        const joint = joints[indices[i]!]!;
        const name = joint.getName();
        torso ||= TORSO.has(name);
        appendage &&= APPENDAGE.has(name) || decorJoints.has(joint);
      }
    }
  }
  return { torso, appendage };
}

const clavicleMax = 15, toeMin = -10, toeMax = 40;
export const JOINT_LIMITS = {
  clavicle: `锁骨 pitch/yaw 各限 ±${clavicleMax}°，roll 必须为 0`,
  toe: `前脚掌只允许 pitch −${-toeMin}° 到 ${toeMax}°`,
};
const extraJoints = SKELETON_V2.bones.filter(b => !SKELETON.bones.some(old => old.name === b.name));
const inverse = ([x, y, z, w]: Q): Q => [-x, -y, -z, w];

/** 去掉父骨运动和静止轴向，得到作者在骨架空间施加的旋转。glTF 中向上为 Y。 */
function jointError(name: string, q: Q): string | undefined {
  const x = qrot(q, [1, 0, 0]), y = qrot(q, [0, 1, 0]);
  const deg = 180 / Math.PI;
  if (!q.every(Number.isFinite) || Math.abs(Math.hypot(...q) - 1) > 0.001) return '旋转须为单位四元数';
  if (name.startsWith('toe_')) {
    const pitch = Math.atan2(x[1], x[0]) * deg;
    if (Math.hypot(x[2], y[2]) > 0.0001 || pitch < toeMin - 0.01 || pitch > toeMax + 0.01 || y[1] < 0)
      return JOINT_LIMITS.toe;
  } else {
    const yaw = Math.atan2(-x[2], x[0]) * deg;
    const pitch = Math.atan2(-qrot(q, [0, 0, 1])[1], y[1]) * deg;
    if (Math.abs(x[1]) > 0.0001 || Math.abs(yaw) > clavicleMax + 0.01 || Math.abs(pitch) > clavicleMax + 0.01)
      return JOINT_LIMITS.clavicle;
  }
}

export function checkVisual(
  rig: Rig, meta: AnimMeta, body: Body = STANDARD_BODY, opts: { limits?: VisualLimits; restPose?: RestPose } = {},
): ValidationError[] {
  const limits = opts.limits ?? VISUAL_LIMITS;
  const errors: ValidationError[] = [];
  const add = (path: string, actual: unknown, allowed: string, hint?: string) => errors.push(hint ? { path, actual, allowed, hint } : { path, actual, allowed });

  // 1. 标准骨架：骨骼齐全；除武器末端外，静止位置不可改
  for (const name of rig.duplicates) add(`fighter.glb#nodes.${name}`, '重复', '节点名不能重复（不能用同名节点冒充标准骨骼）');
  const rest = sampleWorld(rig, null, 0);
  const skeleton = extraJoints.some(b => rig.nodes.has(b.name)) ? SKELETON_V2 : SKELETON;
  if (meta.skeleton !== skeleton.id) add('anim.json#skeleton', meta.skeleton,
    `${skeleton.id}（按 GLB 节点识别，v2 必须完整包含 ${extraJoints.map(b => b.name).join(', ')}，v1 不含这些节点。${JOINT_LIMITS.clavicle}，${JOINT_LIMITS.toe}）`);
  const want = new Map(scaleSkeleton(body, opts.restPose, skeleton).map(b => [b.name, b]));
  for (const b of skeleton.bones) {
    const p = rest.pos.get(b.name);
    if (b.group && !want.has(b.name)) {
      if (p) add(`fighter.glb#nodes.${b.name}`, '存在', `manifest.json 的 body.${b.group} 为 false 时不能有这根骨骼`, `要用${b.group === 'wings' ? '翅膀' : '尾巴'}就在 manifest.json 的 body 里写 "${b.group}": true`);
      continue;
    }
    if (!p) { add(`fighter.glb#nodes.${b.name}`, undefined, b.group ? `body.${b.group} 为 true 时必须有整组骨骼` : '缺少标准骨骼'); continue; }
    const parent = rig.nodes.get(b.name)!.getParentNode()?.getName() ?? null;
    if (parent !== (b.parent ?? 'Armature')) add(`fighter.glb#nodes.${b.name}`, parent, `父节点必须是 ${b.parent ?? 'Armature'}`);
    if (b.movable) continue;
    const head = toGltf(want.get(b.name)!.head.map(v => v / 1000));
    const d = Math.hypot(p[0] - head[0], p[1] - head[1], p[2] - head[2]);
    if (d > limits.restTolerance) add(`fighter.glb#nodes.${b.name}`, `偏离 ${(d * 1000).toFixed(1)} mm`, '骨位必须与 manifest.json 的 body 和 restPose 对应（武器末端除外）', '通过 manifest.json 的 body 和 restPose 设置骨架');
  }

  // 2. 三角面与贴图
  const meshNodes = [...rig.nodes.values()].filter(n => n.getMesh());
  const tris = meshNodes.reduce((s, n) => s + triangles(n), 0);
  if (tris > limits.maxTriangles) add('fighter.glb#meshes', tris, `三角面 ≤ ${limits.maxTriangles}`);
  const textures = rig.doc.getRoot().listTextures();
  if (textures.length > limits.maxTextures) add('fighter.glb#textures', textures.length, `贴图 ≤ ${limits.maxTextures} 张`);
  for (const t of textures) {
    let size: [number, number] | null;
    try { size = t.getSize(); } catch { size = null; } // 损坏的图片读不出尺寸时只按张数计
    if (size && Math.max(size[0], size[1]) > limits.maxTextureSize) add(`fighter.glb#textures.${t.getName()}`, size, `每张 ≤ ${limits.maxTextureSize}²`);
  }

  const standardJoints = new Set([...want.keys()].map(name => rig.nodes.get(name)).filter((n): n is Node => n !== undefined));
  // 2a. 装饰骨链须挂在场景中的标准变形骨下。
  const decorNodes = [...rig.nodes.values()].filter(n => n.getName().startsWith('decor_'));
  if (decorNodes.length > limits.maxDecorBones) {
    add('fighter.glb#nodes.decor_*', decorNodes.length, limits.maxDecorBones
      ? `装饰骨 ≤ ${limits.maxDecorBones} 根`
      : '装饰骨只在 manifest.json 的 visualProfile 为 showcase 时可用');
  }
  const decorJoints = new Set<Node>();
  for (const n of decorNodes) {
    const name = n.getName();
    if (!DECOR_BONE.test(name)) {
      add(`fighter.glb#nodes.${name}`, name, '装饰骨须按 decor_<链名>_<序号> 命名');
      continue;
    }
    let parent = n.getParentNode();
    while (parent && DECOR_BONE.test(parent.getName())) parent = parent.getParentNode();
    if (!parent || !standardJoints.has(parent) || !DEFORM.has(parent.getName())) {
      add(`fighter.glb#nodes.${name}`, parent?.getName() ?? null, '装饰骨链的第一节要挂在标准变形骨下');
    } else if (limits.maxDecorBones > 0) {
      decorJoints.add(n);
    }
  }

  // 2b. 蒙皮权重及实际参与变形的躯干骨
  const skinTorso = new Set<Node>(), skinAppendage = new Set<Node>();
  for (const n of meshNodes) {
    if (!n.getSkin()) continue;
    const check = checkSkin(n, standardJoints, decorJoints);
    if ('actual' in check) add('fighter.glb#skins.' + n.getName(), check.actual, check.allowed);
    else {
      if (check.torso) skinTorso.add(n);
      if (check.appendage) skinAppendage.add(n);
    }
  }

  // 3. 包围盒
  const scene = rig.doc.getRoot().getDefaultScene() ?? rig.doc.getRoot().listScenes()[0];
  // 翅膀、尾巴上的部件不算：尾巴往身后伸、翅膀往两侧张，它们不进受击框，只量身体本身。
  // 蒙皮网格挂在骨架节点下而不是骨骼下，按实际加权的骨骼判断。
  const onAppendage = (n: Node) => {
    if (n.getSkin()) return skinAppendage.has(n);
    for (let p = n.getParentNode(); p; p = p.getParentNode()) if (APPENDAGE.has(p.getName())) return true;
    return false;
  };
  const bodyNodes = meshNodes.filter(n => !onAppendage(n));
  if (scene && bodyNodes.length) {
    const all = bodyNodes.map(n => getBounds(n));
    const b = { min: [0, 1, 2].map(i => Math.min(...all.map(x => x.min[i]!))), max: [0, 1, 2].map(i => Math.max(...all.map(x => x.max[i]!))) };
    const h = Math.round((b.max[1] - b.min[1]) * 1000);
    const w = Math.round((b.max[0] - b.min[0]) * 1000);
    const [lo, hi] = limits.heightRatio;
    const hs = bodyStats(body).hurt.stand;
    if (h < lo * hs.h || h > hi * hs.h) add('fighter.glb#bounds.height', h, `${lo * hs.h}–${hi * hs.h} mm（站立受击区 ${hs.h} 的 ${lo}–${hi} 倍）`);
    if (w > limits.maxWidthRatio * hs.w) add('fighter.glb#bounds.width', w, `≤ ${limits.maxWidthRatio * hs.w} mm`);
  }

  // 4. 躯干主体：pelvis/spine/chest 上包围体积最大的部件，alpha ≥ 0.7。
  // 优先在刚性部件里找：裙摆这类蒙皮网格也带骨盆权重、体积往往比胸部大，不能让它顶替躯干主体。
  // 没有刚性躯干部件时（整身蒙皮），才在加权到躯干骨的蒙皮网格里找。
  const rigidTorso = meshNodes.filter(n => !n.getSkin() && TORSO.has(n.getParentNode()?.getName() ?? ''));
  const torso = rigidTorso.length ? rigidTorso : meshNodes.filter(n => skinTorso.has(n));
  if (torso.length === 0) add('fighter.glb#torso', 0, '躯干（pelvis/spine/chest）上至少要有一个部件');
  else {
    const main = torso.reduce((a, b) => (volume(b) > volume(a) ? b : a));
    const alpha = Math.min(...main.getMesh()!.listPrimitives().map(p => p.getMaterial()?.getBaseColorFactor()[3] ?? 1));
    if (alpha < limits.minTorsoAlpha) add('fighter.glb#torso', alpha, `躯干主体 alpha ≥ ${limits.minTorsoAlpha}`);
  }

  // 5. 骨盆水平偏移（动画只能原地做）
  const restX = rest.pos.get('pelvis')?.[0] ?? 0;
  for (const [name, anim] of rig.anims) {
    const frames = meta.actions[name] ? meta.actions[name]!.end - meta.actions[name]!.start + 1 : 1;
    const pending = new Set(skeleton === SKELETON_V2 ? extraJoints : []);
    let worst = 0;
    for (let f = 1; f <= frames; f++) {
      const pose = sampleWorld(rig, anim, frameTime(f, meta.fps));
      const x = pose.pos.get('pelvis')?.[0] ?? restX;
      for (const b of pending) {
        if (!pose.rot.has(b.name) || !pose.rot.has(b.parent!)) continue;
        const delta = (n: string) => qmul(pose.rot.get(n)!, inverse(rest.rot.get(n)!));
        const q = qmul(inverse(delta(b.parent!)), delta(b.name));
        const error = jointError(b.name, q);
        if (error) {
          add(`fighter.glb#animations.${name}.${b.name}[${f}]`, q, error);
          pending.delete(b);
        }
      }
      worst = Math.max(worst, Math.abs(x - restX) * 1000);
    }
    if (worst > limits.maxRootOffset) add(`anim.json#actions.${name}`, Math.round(worst), `骨盆水平偏移 ≤ ${limits.maxRootOffset} u`, '位移请写在 moves.json 的积木参数里，动画要原地做');
  }

  // 6. 动画必须是 60 fps；除骨盆外不能有平移动画，任何骨骼都不能有缩放动画（骨长锁定）
  const restT = new Map(skeleton.bones.map(b => [b.name, rig.nodes.get(b.name)?.getTranslation()] as const));
  for (const n of decorNodes) restT.set(n.getName(), n.getTranslation());
  for (const [name, anim] of rig.anims) {
    const act = meta.actions[name];
    let fpsBad = false;
    let lockBad = '';
    for (const ch of anim.listChannels()) {
      const node = ch.getTargetNode();
      const times = ch.getSampler()?.getInput()?.getArray();
      const vals = ch.getSampler()?.getOutput()?.getArray();
      if (!node || !times || !vals) continue;
      if (times.length > 1 && Math.abs(times[1]! - times[0]! - 1 / 60) > 1e-4) fpsBad = true;
      if (act && Math.abs(times[times.length - 1]! - (act.end - act.start) / 60) > 1e-3) fpsBad = true;
      const bone = node.getName();
      if (!restT.has(bone)) continue;
      const path = ch.getTargetPath();
      if (path === 'scale' && Array.from(vals).some(v => Math.abs(v - 1) > 1e-3)) lockBad = `${bone} 有缩放动画`;
      if (path === 'translation' && bone !== 'pelvis') {
        const r = restT.get(bone)!;
        for (let k = 0; k + 2 < vals.length; k += 3) {
          if (Math.hypot(vals[k]! - r[0], vals[k + 1]! - r[1], vals[k + 2]! - r[2]) > limits.restTolerance) { lockBad = `${bone} 有平移动画`; break; }
        }
      }
    }
    if (fpsBad) add(`anim.json#actions.${name}.fps`, '采样间隔或时长与 60 fps 不符', '场景必须是 60 fps，动作帧范围与 anim.json 一致');
    if (lockBad) add(`fighter.glb#animations.${name}`, lockBad, '骨长锁定：只有 pelvis 可以有平移动画（loc），任何骨骼都不能缩放');
  }

  const landing = meta.actions.landing;
  if (rig.anims.has('landing') !== !!landing || (landing && landing.end - landing.start !== 2))
    add('anim.json#actions.landing', landing, '可选 landing 动作须与 GLB 一致，长度为 3 帧');
  // 7. 通用动作齐全
  for (const name of COMMON_ACTIONS) if (!rig.anims.has(name)) add(`anim.json#actions.${name}`, undefined, '缺少通用动作');
  return errors;
}
