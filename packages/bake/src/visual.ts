import { getBounds, type Node } from '@gltf-transform/core';
import type { ValidationError } from '@arena/spec';
import { COMMON_ACTIONS, type AnimMeta } from './anim';
import { frameTime, sampleWorld, type Rig } from './gltf';
import { SKELETON, toGltf } from './skeleton';

export const VISUAL_LIMITS = {
  maxTriangles: 20000,
  maxTextures: 4,
  maxTextureSize: 2048,
  /** 包围盒高度 / 站立受击区高度 1700 */
  heightRatio: [0.8, 1.4] as const,
  /** 包围盒宽度（X）/ 受击区宽度 600，只限上限 */
  maxWidthRatio: 1.4,
  minTorsoAlpha: 0.7,
  maxRootOffset: 300,
  restTolerance: 0.002,
};
const TORSO = new Set(['pelvis', 'spine', 'chest']);

function triangles(n: Node): number {
  let t = 0;
  for (const p of n.getMesh()?.listPrimitives() ?? []) {
    const idx = p.getIndices();
    const count = idx ? idx.getCount() : p.getAttribute('POSITION')?.getCount() ?? 0;
    t += Math.floor(count / 3);
  }
  return t;
}

export function checkVisual(rig: Rig, meta: AnimMeta, limits = VISUAL_LIMITS): ValidationError[] {
  const errors: ValidationError[] = [];
  const add = (path: string, actual: unknown, allowed: string, hint?: string) => errors.push(hint ? { path, actual, allowed, hint } : { path, actual, allowed });

  // 1. 标准骨架：骨骼齐全；除武器末端外，静止位置不可改
  const rest = sampleWorld(rig, null, 0);
  for (const b of SKELETON.bones) {
    const p = rest.pos.get(b.name);
    if (!p) { add(`fighter.glb#nodes.${b.name}`, undefined, '缺少标准骨骼'); continue; }
    if (b.movable) continue;
    const want = toGltf(b.head);
    const d = Math.hypot(p[0] - want[0], p[1] - want[1], p[2] - want[2]);
    if (d > limits.restTolerance) add(`fighter.glb#nodes.${b.name}`, `偏离 ${(d * 1000).toFixed(1)} mm`, '标准骨架的静止姿态不可修改（武器末端除外）', '用 kit.set_weapon_tip 调整武器长度，不要改骨骼');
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

  // 3. 包围盒
  const scene = rig.doc.getRoot().getDefaultScene() ?? rig.doc.getRoot().listScenes()[0];
  if (scene && meshNodes.length) {
    const b = getBounds(scene);
    const h = Math.round((b.max[1] - b.min[1]) * 1000);
    const w = Math.round((b.max[0] - b.min[0]) * 1000);
    const [lo, hi] = limits.heightRatio;
    if (h < lo * 1700 || h > hi * 1700) add('fighter.glb#bounds.height', h, `${lo * 1700}–${hi * 1700} mm（站立受击区 1700 的 ${lo}–${hi} 倍）`);
    if (w > limits.maxWidthRatio * 600) add('fighter.glb#bounds.width', w, `≤ ${limits.maxWidthRatio * 600} mm`);
  }

  // 4. 躯干主体：pelvis/spine/chest 上三角面最多的部件，alpha ≥ 0.7
  const torso = meshNodes.filter(n => n.getSkin() || TORSO.has(n.getParentNode()?.getName() ?? ''));
  if (torso.length === 0) add('fighter.glb#torso', 0, '躯干（pelvis/spine/chest）上至少要有一个部件');
  else {
    const main = torso.reduce((a, b) => (triangles(b) > triangles(a) ? b : a));
    const alpha = Math.min(...main.getMesh()!.listPrimitives().map(p => p.getMaterial()?.getBaseColorFactor()[3] ?? 1));
    if (alpha < limits.minTorsoAlpha) add('fighter.glb#torso', alpha, `躯干主体 alpha ≥ ${limits.minTorsoAlpha}`);
  }

  // 5. 骨盆水平偏移（动画只能原地做）
  const restX = rest.pos.get('pelvis')?.[0] ?? 0;
  for (const [name, anim] of rig.anims) {
    const frames = meta.actions[name] ? meta.actions[name]!.end - meta.actions[name]!.start + 1 : 1;
    let worst = 0;
    for (let f = 1; f <= frames; f++) {
      const x = sampleWorld(rig, anim, frameTime(f, meta.fps)).pos.get('pelvis')?.[0] ?? restX;
      worst = Math.max(worst, Math.abs(x - restX) * 1000);
    }
    if (worst > limits.maxRootOffset) add(`anim.json#actions.${name}`, Math.round(worst), `骨盆水平偏移 ≤ ${limits.maxRootOffset} u`, '位移请写在 moves.json 的积木参数里，动画要原地做');
  }

  // 6. 通用动作齐全
  for (const name of COMMON_ACTIONS) if (!rig.anims.has(name)) add(`anim.json#actions.${name}`, undefined, '缺少通用动作');
  return errors;
}
