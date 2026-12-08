import { getBounds, NodeIO, Primitive, type Document } from '@gltf-transform/core';
import { RULES } from '@arena/sim';

export interface StageLimits { triangles: number; materials: number; textures: number; textureSize: number; bytes: number }

/** 暂定上限，待不同题材的场景完成性能验证后再定正式值。 */
export const STAGE_LIMITS: StageLimits = { triangles: 40_000, materials: 32, textures: 8, textureSize: 2048, bytes: 8 * 1024 * 1024 };
export const STAGE_LAYERS = ['floor', 'foreground', 'mid', 'far'] as const;

const LIGHTS_EXTENSION = 'KHR_lights_punctual';
const MEBIBYTE = 1024 * 1024;
const message = (error: unknown): string => error instanceof Error ? error.message : String(error);
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const finitePoint = (value: unknown): boolean =>
  Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);

/** 在交给 NodeIO 前先检查容器和原始资源声明，不解析外部资源。 */
function glbJson(glb: Uint8Array): Record<string, unknown> {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  if (glb.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2) {
    throw new Error('需要 GLB 2.0 文件');
  }
  const size = view.getUint32(12, true);
  if (view.getUint32(8, true) !== glb.byteLength || view.getUint32(16, true) !== 0x4e4f534a
    || size === 0 || size % 4 !== 0 || size > glb.byteLength - 20) {
    throw new Error('GLB 长度或 JSON 块不合法');
  }
  const json: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(glb.subarray(20, 20 + size)));
  if (!isObject(json)) throw new Error('GLB 的 JSON 块必须是对象');
  return json;
}

/** blocking：资源声明非法或引用外部文件，不能再交给 NodeIO 解析 */
function inspectResources(json: Record<string, unknown>): { issues: string[]; blocking: boolean } {
  const issues: string[] = [];
  let blocking = false;
  for (const name of ['buffers', 'images']) {
    const resources = json[name];
    if (resources === undefined) continue;
    if (!Array.isArray(resources) || resources.some(resource => !isObject(resource))) {
      issues.push('GLB 的 ' + name + ' 声明必须是对象数组');
      blocking = true;
    } else if (resources.some(resource => Object.hasOwn(resource, 'uri'))) {
      issues.push(name + ' 包含 uri，场景必须自包含');
      blocking = true;
    }
  }
  const used = json.extensionsUsed;
  const required = json.extensionsRequired;
  const extensions = json.extensions;
  const nodes = json.nodes;
  const hasLights = (value: unknown) => isObject(value) && Object.hasOwn(value, LIGHTS_EXTENSION);
  if ((Array.isArray(used) && used.includes(LIGHTS_EXTENSION))
    || (Array.isArray(required) && required.includes(LIGHTS_EXTENSION))
    || hasLights(extensions) || (Array.isArray(nodes) && nodes.some(node => isObject(node) && hasLights(node.extensions)))) {
    issues.push('带了灯光，灯光归宿主管理');
  }
  return { issues, blocking };
}

function validPositionBounds(json: Record<string, unknown>): boolean {
  const meshes = Array.isArray(json.meshes) ? json.meshes : [];
  const accessors = Array.isArray(json.accessors) ? json.accessors : [];
  for (const mesh of meshes) {
    if (!isObject(mesh) || !Array.isArray(mesh.primitives)) continue;
    for (const primitive of mesh.primitives) {
      if (!isObject(primitive) || !isObject(primitive.attributes)) return false;
      const index = primitive.attributes.POSITION;
      const position: unknown = typeof index === 'number' ? accessors[index] : undefined;
      if (!isObject(position) || !finitePoint(position.min) || !finitePoint(position.max)) return false;
    }
  }
  return true;
}

function triangles(doc: Document): number {
  let count = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const n = primitive.getIndices()?.getCount() ?? primitive.getAttribute('POSITION')?.getCount() ?? 0;
      switch (primitive.getMode()) {
        case Primitive.Mode.TRIANGLES:
          count += Math.floor(n / 3);
          break;
        case Primitive.Mode.TRIANGLE_FAN:
        case Primitive.Mode.TRIANGLE_STRIP:
          count += Math.max(0, n - 2);
          break;
      }
    }
  }
  return count;
}

export async function checkStage(glb: Uint8Array, o: { stageHalf?: number; limits?: StageLimits } = {}): Promise<string[]> {
  const half = o.stageHalf ?? RULES.stageHalf / 1000;
  const limits = o.limits ?? STAGE_LIMITS;
  // 一次列全所有问题；只有 GLB 本身读不出来时才停
  const errors: string[] = [];
  if (glb.byteLength > limits.bytes) {
    errors.push('文件 ' + (glb.byteLength / MEBIBYTE).toFixed(1) + ' MiB，上限 ' + (limits.bytes / MEBIBYTE) + ' MiB');
  }
  try {
    const json = glbJson(glb);
    const resources = inspectResources(json);
    errors.push(...resources.issues);
    if (resources.blocking) return errors;
    if (!validPositionBounds(json)) errors.push('POSITION 必须声明有限的顶点范围');
    const doc = await new NodeIO().readBinary(glb);
    const root = doc.getRoot();
    if (root.listCameras().length) errors.push('带了相机，相机归宿主管理');
    const scene = root.getDefaultScene() ?? root.listScenes()[0];
    const tops = scene?.listChildren() ?? [];
    const names = tops.map(node => node.getName());
    for (const layer of STAGE_LAYERS) {
      const count = names.filter(name => name === layer).length;
      if (count === 0) errors.push('缺少根节点 ' + layer);
      if (count > 1) errors.push('根节点 ' + layer + ' 重复');
    }
    const layers = new Set<string>(STAGE_LAYERS);
    for (const name of names) {
      if (!layers.has(name)) errors.push('多出根节点 ' + (name || '（未命名）') + '，只允许 ' + STAGE_LAYERS.join(' / '));
    }

    const positions = root.listMeshes().flatMap(mesh => mesh.listPrimitives()).map(p => p.getAttribute('POSITION'));
    if (positions.some(position => !position?.getArray()?.every(Number.isFinite) || position.getCount() === 0)) {
      errors.push('图元必须含有有限的顶点坐标');
    }

    const floor = tops.find(node => node.getName() === 'floor');
    if (floor) {
      const { min, max } = getBounds(floor);
      if (![...min, ...max].every(Number.isFinite) || min.some((value, i) => value > max[i]!)) {
        errors.push('地面必须含有可计算范围的几何');
      } else {
        if (max[1] > 0.05) errors.push('地面最高点 ' + max[1].toFixed(3) + ' m，不能高过 Y=0.05 m');
        if (min[0] > -(half + 1) || max[0] < half + 1) {
          errors.push('地面 X 范围 ' + min[0].toFixed(1) + '–' + max[0].toFixed(1) + ' m，要覆盖战线 ±' + (half + 1).toFixed(1) + ' m');
        }
      }
    }

    const tris = triangles(doc);
    if (tris > limits.triangles) errors.push('三角面 ' + tris + '，上限 ' + limits.triangles);
    const materials = root.listMaterials().length;
    if (materials > limits.materials) errors.push('材质 ' + materials + ' 种，上限 ' + limits.materials);
    const textures = root.listTextures();
    if (textures.length > limits.textures) errors.push('贴图 ' + textures.length + ' 张，上限 ' + limits.textures);
    for (const texture of textures) {
      const size = texture.getSize();
      if (!size || size.some(side => !Number.isFinite(side) || side < 1)) {
        errors.push('无法读取贴图尺寸 ' + texture.getName());
      } else if (Math.max(...size) > limits.textureSize) {
        errors.push('贴图 ' + texture.getName() + ' 尺寸 ' + size.join('×') + '，上限 ' + limits.textureSize + '²');
      }
    }
  } catch (error) {
    errors.push('无法读取：' + message(error));
  }
  return errors;
}
