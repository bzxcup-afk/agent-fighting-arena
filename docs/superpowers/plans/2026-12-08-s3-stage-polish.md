# S3 舞台美化（T6）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 现有两座场景（子午台、照水灯市）在 S3 默认的 PBR 画面下好看、可读；每个场景可以配一份环境粒子（火星、尘埃、花瓣、萤火）；场景资产有一道自动验收，以后新增或替换场景（包括外部生成的静态资产）都要先过这道检查。

**Architecture:** 只改渲染层和网页，不碰 `sim` / `spec` / `bake`，对历史回放立刻生效，不改变实验条件。场景验收是一个读 GLB 的纯函数（`@gltf-transform/core`），既跑在 Vitest 里覆盖 `stages/*/stage.glb`，也有命令行入口。环境粒子由 `stages/<id>/ambient.json` 描述，`packages/render/src/ambient.ts` 解析并用 Babylon `ParticleSystem` 生成，经 `createStage` 的新参数 `ambient` 接入对战、回放和角色页；不进模拟和回放哈希。PBR 下的调色在各场景的 Blender 源文件里改，重新导出 GLB。

**Tech Stack:** TypeScript（Babylon.js 8.56、NullEngine 测试、Vitest、`@gltf-transform/core`）、Vite `import.meta.glob`、Blender 4.5（场景源文件 `stages/<id>/build.py`）。

**Spec:** [S3 赛季计划](../../specs/2026-12-07-s3-season-plan.md) P1 的 T6；[外观美化方案](../../specs/2026-12-07-visual-appearance-upgrade-options.md) 方案 1 第 3 点“舞台环境升级”；[模块化战斗场景设计](../../specs/2026-12-03-modular-stages.md)（四层约定、“自动验收”一节）。

## 现状与范围

- 地面材质和远景已经在 S2 末做过：两座场景都是 Blender 生成的四层 GLB（`floor` / `foreground` / `mid` / `far`），子午台 6,822 个三角面。本计划不重做场景，只补三件事：PBR 下的观感核对与调整、环境粒子、资产验收。
- T5 合并后默认画面是 PBR（ACES 色调映射、环境反射、SSAO、Bloom 阈值 0.85），场景在 PBR 下还没有核对过（T5 复审第 4 条）。
- **不在本计划**：用 Tripo 生成静态背景资产（方案路径 A）。它要用外部付费服务和用户账号，素材许可也要用户确认。本计划的验收工具做完后，路径 A 的资产直接走同一道检查即可，另开任务时再定。

## Global Constraints

- 场景只影响观看：战斗边界、命中判定、AI 观测、回放检查点都由模拟层决定；同一回放可以切换不同布景。粒子不进模拟、不进回放哈希。
- 相机、主光、轮廓光、影子归宿主；场景 GLB 只交付视觉几何、材质和内嵌资源，拒收相机、灯光、外部 URI。
- 坐标以运行时为准：米制，X 沿战线，Y 向上，角色在 Z=0，相机在正 Z 一侧；角色脚底在 Y=0。
- 粒子不能挡住角色：默认发射区在战线后方（Z < −1），数量上限 400。
- 预览页（`mode=preview`）和盲评用统一练习背景，不加粒子，截图保持稳定。
- 系统设置“减少动态效果”（`prefers-reduced-motion: reduce`）时不放环境粒子。
- 资源规模上限是暂定值（场景设计文档写明“待两三种不同题材跑过后再定正式上限”）：三角面 ≤ 40,000、材质 ≤ 32、贴图 ≤ 8 张且每张 ≤ 2048²、GLB ≤ 8 MB。
- 写文件用 LF 行尾。单独开工作树（分支 `feat/s3-stage-polish`），只 `git add` 具体文件。只改 `packages/render` 和 `apps/arena`，不需要重建构建镜像；改了 `packages/render` 合并后要重新 `pnpm --filter @arena/app build`（`arena_render_preview` 用它）。

## Review Focus

1. **回放暂停、逐帧和拖动进度条**：环境粒子按真实时间飘，暂停时仍在动是预期行为；但切换回放（`load` 重建场景）时旧粒子系统要随旧场景释放，不能叠加。Task 2 有测试（`dispose` 后场景里没有残留粒子系统）。
2. **未知或写坏的 `ambient.json`**：类型错、数量越界、种类拼错时，网页不能白屏；解析失败在控制台报告，场景照常加载、只是没有粒子。Task 2 有测试。
3. **练习台和缺失场景**：`stage=practice`、未知场景、GLB 加载失败时都不放粒子。Task 3 有测试。
4. **现有两座场景必须通过新验收**：阈值以它们为基准，若某项不过，先判断是场景问题还是阈值不合理，在文档里写明取舍，不能为了过检查放宽到失去意义。Task 1 有测试（遍历 `stages/*/stage.glb`）。
5. **PBR 下发光材质过曝**：照水灯市的河灯、灯笼自发光在 Bloom 下可能糊成一片、晃到角色。Task 4 的截图核对覆盖，改源文件后 classic 画面也要复查。

---

### Task 1: 场景资产验收

**Files:**
- Create: `apps/arena/scripts/stage-check.ts`（纯函数）、`apps/arena/scripts/check-stages.ts`（命令行）
- Modify: `apps/arena/package.json`（脚本 `check-stages`；devDependencies 加 `"@gltf-transform/core": "^4.5.1"`，与 `packages/bake` 同版本）
- Test: `apps/arena/test/stage-check.test.ts`

**Interfaces:**
- Produces:
  - `export interface StageLimits { triangles: number; materials: number; textures: number; textureSize: number; bytes: number }`
  - `export const STAGE_LIMITS: StageLimits = { triangles: 40_000, materials: 32, textures: 8, textureSize: 2048, bytes: 8 * 1024 * 1024 }`
  - `export const STAGE_LAYERS = ['floor', 'foreground', 'mid', 'far'] as const`
  - `export async function checkStage(glb: Uint8Array, o?: { stageHalf?: number; limits?: StageLimits }): Promise<string[]>`：返回中文问题列表，空数组表示通过。`stageHalf` 默认 `RULES.stageHalf / 1000`（米）。
  - 检查项：
    1. 默认场景的根节点恰好是 `STAGE_LAYERS` 四个（不多不少）。
    2. 没有相机（`root.listCameras()`）；`extensionsUsed` 里没有 `KHR_lights_punctual`。
    3. GLB 的 JSON 块里 `buffers[*].uri`、`images[*].uri` 都不存在（自包含）。
    4. 每个 `POSITION` 访问器的 min/max 都是有限数。
    5. `floor` 层包围盒：`max.y ≤ 0.05`，且 X 方向覆盖 `[-(stageHalf + 1), stageHalf + 1]`（墙边镜头仍有地面）。
    6. 三角面、材质数、贴图张数与尺寸、字节数不超 `limits`。

- [ ] **Step 1: 写失败的测试**

```ts
// apps/arena/test/stage-check.test.ts
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { checkStage, STAGE_LAYERS } from '../scripts/stage-check';

const STAGES = resolve(import.meta.dirname, '../../../stages');

async function synth(o: { layers?: string[]; floorY?: number; floorHalf?: number; camera?: boolean; nan?: boolean } = {}): Promise<Uint8Array> {
  const doc = new Document();
  const buf = doc.createBuffer();
  const scene = doc.createScene('s');
  doc.getRoot().setDefaultScene(scene);
  for (const name of o.layers ?? [...STAGE_LAYERS]) {
    const half = name === 'floor' ? (o.floorHalf ?? 12) : 1;
    const y = name === 'floor' ? (o.floorY ?? 0) : 1;
    const p = new Float32Array([-half, y, -1, half, y, -1, half, y, 1]);
    if (o.nan && name === 'mid') p[0] = Number.NaN;
    const prim = doc.createPrimitive().setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(p).setBuffer(buf));
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
  }
  if (o.camera) scene.addChild(doc.createNode('cam').setCamera(doc.createCamera('c')));
  return new NodeIO().writeBinary(doc);
}

describe('checkStage', () => {
  it('合规的四层场景通过', async () => {
    expect(await checkStage(await synth(), { stageHalf: 5 })).toEqual([]);
  });
  it('缺层或多出根节点', async () => {
    expect((await checkStage(await synth({ layers: ['floor', 'mid', 'far'] }), { stageHalf: 5 })).join()).toContain('foreground');
    expect((await checkStage(await synth({ layers: [...STAGE_LAYERS, 'extra'] }), { stageHalf: 5 })).join()).toContain('extra');
  });
  it('拒收相机', async () => {
    expect((await checkStage(await synth({ camera: true }), { stageHalf: 5 })).join()).toContain('相机');
  });
  it('地面抬高或不够宽', async () => {
    expect((await checkStage(await synth({ floorY: 0.3 }), { stageHalf: 5 })).join()).toContain('地面');
    expect((await checkStage(await synth({ floorHalf: 4 }), { stageHalf: 5 })).join()).toContain('地面');
  });
  it('坐标里有 NaN', async () => {
    expect((await checkStage(await synth({ nan: true }), { stageHalf: 5 })).join()).toContain('有限');
  });
  it('超出资源上限', async () => {
    const limits = { triangles: 0, materials: 32, textures: 8, textureSize: 2048, bytes: 8 << 20 };
    expect((await checkStage(await synth(), { stageHalf: 5, limits })).join()).toContain('三角面');
  });
  it('仓库里每个场景都通过', async () => {
    const ids = readdirSync(STAGES).filter(id => existsSync(join(STAGES, id, 'stage.glb')));
    expect(ids.length).toBeGreaterThanOrEqual(2);
    for (const id of ids) expect(await checkStage(readFileSync(join(STAGES, id, 'stage.glb'))), id).toEqual([]);
  });
});
```

合成三角形只有 3 个顶点、没有索引，三角面数为 1；`triangles: 0` 时必然超限。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm exec vitest run apps/arena/test/stage-check.test.ts`
Expected: FAIL，`Cannot find module '../scripts/stage-check'`

- [ ] **Step 3: 实现**

```ts
// apps/arena/scripts/stage-check.ts
import { getBounds, NodeIO, type Document } from '@gltf-transform/core';
import { RULES } from '@arena/sim';

export interface StageLimits { triangles: number; materials: number; textures: number; textureSize: number; bytes: number }
/** 暂定上限：场景设计文档约定待两三种题材跑过后再定正式值 */
export const STAGE_LIMITS: StageLimits = { triangles: 40_000, materials: 32, textures: 8, textureSize: 2048, bytes: 8 * 1024 * 1024 };
export const STAGE_LAYERS = ['floor', 'foreground', 'mid', 'far'] as const;

/** 读 GLB 的 JSON 块（不经 gltf-transform，以便看到原始 uri 字段） */
function glbJson(glb: Uint8Array): { buffers?: { uri?: string }[]; images?: { uri?: string }[]; extensionsUsed?: string[] } {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('不是 GLB 文件');
  const len = view.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + len)));
}

function triangles(doc: Document): number {
  let t = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const p of mesh.listPrimitives()) {
      const n = p.getIndices()?.getCount() ?? p.getAttribute('POSITION')?.getCount() ?? 0;
      t += Math.floor(n / 3);
    }
  }
  return t;
}

export async function checkStage(glb: Uint8Array, o: { stageHalf?: number; limits?: StageLimits } = {}): Promise<string[]> {
  const half = o.stageHalf ?? RULES.stageHalf / 1000;
  const limits = o.limits ?? STAGE_LIMITS;
  const errors: string[] = [];
  let json;
  try { json = glbJson(glb); } catch (e) { return [`无法读取：${(e as Error).message}`]; }
  if ([...(json.buffers ?? []), ...(json.images ?? [])].some(x => x.uri !== undefined)) errors.push('引用了外部文件（uri），场景必须自包含');
  if ((json.extensionsUsed ?? []).includes('KHR_lights_punctual')) errors.push('带了灯光，灯光归宿主管理');

  const doc = await new NodeIO().readBinary(glb);
  const root = doc.getRoot();
  if (root.listCameras().length) errors.push('带了相机，相机归宿主管理');
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  const tops = scene?.listChildren() ?? [];
  const names = tops.map(n => n.getName());
  for (const want of STAGE_LAYERS) if (!names.includes(want)) errors.push(`缺少根节点 ${want}`);
  for (const name of names) if (!(STAGE_LAYERS as readonly string[]).includes(name)) errors.push(`多出根节点 ${name}（只允许 ${STAGE_LAYERS.join(' / ')}）`);

  const positions = root.listMeshes().flatMap(m => m.listPrimitives()).map(p => p.getAttribute('POSITION')).filter(a => a !== null);
  if (positions.some(a => Array.from(a.getArray() ?? []).some(v => !Number.isFinite(v)))) errors.push('顶点坐标必须是有限数');

  const floor = tops.find(n => n.getName() === 'floor');
  if (floor) {
    const b = getBounds(floor);
    if (b.max[1]! > 0.05) errors.push(`地面最高点 ${b.max[1]!.toFixed(3)} m，角色脚底在 Y=0，地面层不能高过 0.05 m`);
    if (b.min[0]! > -(half + 1) || b.max[0]! < half + 1) errors.push(`地面 X 范围 ${b.min[0]!.toFixed(1)}–${b.max[0]!.toFixed(1)} m，要覆盖战线 ±${(half + 1).toFixed(1)} m`);
  }

  const tris = triangles(doc);
  if (tris > limits.triangles) errors.push(`三角面 ${tris}，上限 ${limits.triangles}`);
  const mats = root.listMaterials().length;
  if (mats > limits.materials) errors.push(`材质 ${mats} 种，上限 ${limits.materials}`);
  const textures = root.listTextures();
  if (textures.length > limits.textures) errors.push(`贴图 ${textures.length} 张，上限 ${limits.textures}`);
  for (const t of textures) {
    const size = t.getSize();
    if (size && Math.max(...size) > limits.textureSize) errors.push(`贴图 ${t.getName()} 尺寸 ${size.join('×')}，上限 ${limits.textureSize}²`);
  }
  if (glb.byteLength > limits.bytes) errors.push(`文件 ${(glb.byteLength / 1048576).toFixed(1)} MB，上限 ${(limits.bytes / 1048576).toFixed(0)} MB`);
  return errors;
}
```

```ts
// apps/arena/scripts/check-stages.ts —— pnpm --filter @arena/app check-stages [id…]
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkStage } from './stage-check';

const dir = resolve(import.meta.dirname, '../../../stages');
const ids = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(dir).filter(id => existsSync(join(dir, id, 'stage.glb')));
let bad = 0;
for (const id of ids) {
  const errors = await checkStage(readFileSync(join(dir, id, 'stage.glb')));
  console.log(errors.length ? `✗ ${id}\n${errors.map(e => '  - ' + e).join('\n')}` : `✓ ${id}`);
  bad += errors.length ? 1 : 0;
}
process.exit(bad ? 1 : 0);
```

`apps/arena/package.json` 的 `scripts` 加 `"check-stages": "tsx scripts/check-stages.ts"`，然后 `pnpm install`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm exec vitest run apps/arena/test/stage-check.test.ts`
Expected: PASS。若“仓库里每个场景都通过”失败，按 Review Focus 第 4 条处理：先看是哪一项，场景真有问题就改 `build.py` 重导出，阈值不合理就调 `STAGE_LIMITS` 并在 Task 5 的文档里写明理由。

Run: `pnpm --filter @arena/app check-stages`
Expected: 每个场景一行 `✓`

- [ ] **Step 5: 提交**

```bash
git add apps/arena/scripts/stage-check.ts apps/arena/scripts/check-stages.ts apps/arena/test/stage-check.test.ts apps/arena/package.json pnpm-lock.yaml
git commit -m "feat(arena): 场景资产自动验收（四层、自包含、地面、资源上限）"
```

---

### Task 2: 环境粒子（渲染层）

**Files:**
- Create: `packages/render/src/ambient.ts`
- Modify: `packages/render/src/stage.ts`（`createStage` 加 `ambient`）、`packages/render/src/arena-renderer.ts`（构造参数透传 `ambient`）、`packages/render/src/index.ts`（导出）
- Test: `packages/render/test/ambient.test.ts`

**Interfaces:**
- Produces:
  - `export type AmbientKind = 'embers' | 'dust' | 'petals' | 'fireflies'`
  - `export interface AmbientConfig { kind: AmbientKind; count: number; color?: [number, number, number]; area?: { x: [number, number]; y: [number, number]; z: [number, number] } }`
  - `export function parseAmbient(raw: unknown): { ok: true; value: AmbientConfig } | { ok: false; error: string }`：`count` 取 1–400 的整数；颜色分量 0–1；`area` 每个区间 `lo < hi`，且 `z[1] ≤ -1`（不挡角色）。
  - `export function createAmbient(scene: Scene, cfg: AmbientConfig): ParticleSystem`：没有 `document`（Node 测试里没有 DynamicTexture 画布）时仍创建系统但不设贴图；返回的系统 `name === 'ambient'`，`getCapacity() === cfg.count`，已 `start()`。
  - `createStage(scene, { …, ambient?: AmbientConfig | null })`：有值时调用 `createAmbient`。
  - `ArenaRenderer` 构造参数 `opts.ambient?: AmbientConfig | null` 透传给 `createStage`。
  - 预设（未给 `color` / `area` 时使用）：

    | kind | 默认颜色 | 默认区域 x / y / z | 运动 | 混合 |
    |---|---|---|---|---|
    | `embers` | (1, 0.55, 0.2) | ±9 / 0–1 / −8…−1.5 | 缓慢上升，寿命 4–7 s | ADD |
    | `dust` | (0.9, 0.85, 0.75) | ±9 / 0.2–4 / −8…−1.5 | 极慢漂移，寿命 8–12 s | STANDARD，alpha 0.35 |
    | `petals` | (1, 0.75, 0.85) | ±9 / 3–6 / −8…−1.5 | 斜向下落，带自转，寿命 6–9 s | STANDARD |
    | `fireflies` | (0.85, 1, 0.5) | ±9 / 0.3–3 / −8…−1.5 | 随机游走，闪烁（colorDead 透明），寿命 2–4 s | ADD |

- [ ] **Step 1: 写失败的测试**

```ts
// packages/render/test/ambient.test.ts
import { describe, it, expect } from 'vitest';
import { NullEngine, Scene } from '@babylonjs/core';
import { createAmbient, parseAmbient } from '../src/ambient';
import { createStage } from '../src/stage';

const scene = () => new Scene(new NullEngine());

describe('parseAmbient', () => {
  it('接受最小配置', () => {
    expect(parseAmbient({ kind: 'dust', count: 120 })).toEqual({ ok: true, value: { kind: 'dust', count: 120 } });
  });
  it('拒绝未知种类、越界数量和挡住角色的区域', () => {
    for (const raw of [
      { kind: 'snow', count: 10 },
      { kind: 'dust', count: 0 },
      { kind: 'dust', count: 401 },
      { kind: 'dust', count: 1.5 },
      { kind: 'dust', count: 10, color: [2, 0, 0] },
      { kind: 'dust', count: 10, area: { x: [-1, 1], y: [0, 1], z: [-2, 0.5] } },
      null,
    ]) expect(parseAmbient(raw).ok, JSON.stringify(raw)).toBe(false);
  });
});

describe('createAmbient', () => {
  it('按数量创建并启动粒子系统，发射区在战线后方', () => {
    const s = scene();
    const ps = createAmbient(s, { kind: 'embers', count: 80 })!;
    expect(ps.name).toBe('ambient');
    expect(ps.getCapacity()).toBe(80);
    expect(ps.isStarted()).toBe(true);
    expect(ps.minEmitBox.z).toBeLessThan(ps.maxEmitBox.z);
    expect(ps.maxEmitBox.z).toBeLessThanOrEqual(-1);
  });
  it('场景释放后不残留粒子系统', () => {
    const s = scene();
    createAmbient(s, { kind: 'fireflies', count: 40 });
    s.dispose();
    expect(s.particleSystems.length).toBe(0);
  });
});

describe('createStage 的 ambient 参数', () => {
  it('不给就不创建', () => {
    const s = scene();
    createStage(s, { shadows: false });
    expect(s.particleSystems.some(p => p.name === 'ambient')).toBe(false);
  });
  it('给了就创建一个', () => {
    const s = scene();
    createStage(s, { shadows: false, ambient: { kind: 'petals', count: 60 } });
    expect(s.particleSystems.filter(p => p.name === 'ambient')).toHaveLength(1);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm exec vitest run packages/render/test/ambient.test.ts`
Expected: FAIL，`Cannot find module '../src/ambient'`

- [ ] **Step 3: 实现**

`dotTexture` 已在 `effects.ts` 导出，直接引用。

```ts
// packages/render/src/ambient.ts
import { Color4, ParticleSystem, Vector3, type Scene } from '@babylonjs/core';
import { dotTexture } from './effects';

/** 场景环境粒子：只影响画面，不进模拟和回放哈希 */
export type AmbientKind = 'embers' | 'dust' | 'petals' | 'fireflies';
type Range = [number, number];
export interface AmbientConfig { kind: AmbientKind; count: number; color?: [number, number, number]; area?: { x: Range; y: Range; z: Range } }

interface Preset {
  color: [number, number, number]; area: { x: Range; y: Range; z: Range };
  life: Range; size: Range; dir1: [number, number, number]; dir2: [number, number, number]; power: Range;
  gravity: number; additive: boolean; alpha: number; spin: number;
}

const BACK: Range = [-8, -1.5];
const PRESETS: Record<AmbientKind, Preset> = {
  embers: { color: [1, 0.55, 0.2], area: { x: [-9, 9], y: [0, 1], z: BACK }, life: [4, 7], size: [0.02, 0.05], dir1: [-0.2, 1, -0.1], dir2: [0.2, 1, 0.1], power: [0.3, 0.6], gravity: 0.05, additive: true, alpha: 1, spin: 0 },
  dust: { color: [0.9, 0.85, 0.75], area: { x: [-9, 9], y: [0.2, 4], z: BACK }, life: [8, 12], size: [0.02, 0.06], dir1: [-0.1, -0.05, -0.05], dir2: [0.1, 0.05, 0.05], power: [0.05, 0.15], gravity: 0, additive: false, alpha: 0.35, spin: 0 },
  petals: { color: [1, 0.75, 0.85], area: { x: [-9, 9], y: [3, 6], z: BACK }, life: [6, 9], size: [0.05, 0.09], dir1: [0.3, -0.6, -0.1], dir2: [0.6, -0.4, 0.1], power: [0.4, 0.8], gravity: -0.05, additive: false, alpha: 0.9, spin: 2 },
  fireflies: { color: [0.85, 1, 0.5], area: { x: [-9, 9], y: [0.3, 3], z: BACK }, life: [2, 4], size: [0.03, 0.06], dir1: [-0.3, -0.2, -0.3], dir2: [0.3, 0.3, 0.3], power: [0.1, 0.3], gravity: 0, additive: true, alpha: 1, spin: 0 },
};

const isRange = (r: unknown): r is Range => Array.isArray(r) && r.length === 2 && r.every(Number.isFinite) && r[0] < r[1];

export function parseAmbient(raw: unknown): { ok: true; value: AmbientConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'ambient.json 要是对象' };
  const r = raw as Record<string, unknown>;
  if (typeof r.kind !== 'string' || !Object.hasOwn(PRESETS, r.kind)) return { ok: false, error: `kind 只能是 ${Object.keys(PRESETS).join(' / ')}` };
  if (!Number.isInteger(r.count) || (r.count as number) < 1 || (r.count as number) > 400) return { ok: false, error: 'count 要是 1–400 的整数' };
  const value: AmbientConfig = { kind: r.kind as AmbientKind, count: r.count as number };
  if (r.color !== undefined) {
    const c = r.color;
    if (!Array.isArray(c) || c.length !== 3 || c.some(x => typeof x !== 'number' || x < 0 || x > 1)) return { ok: false, error: 'color 要是 0–1 的 [r, g, b]' };
    value.color = c as [number, number, number];
  }
  if (r.area !== undefined) {
    const a = r.area as Record<string, unknown>;
    if (!a || !isRange(a.x) || !isRange(a.y) || !isRange(a.z)) return { ok: false, error: 'area 的 x / y / z 都要是 [小, 大]' };
    if (a.z[1] > -1) return { ok: false, error: 'area.z 上限要 ≤ -1（粒子放在战线后方，不挡角色）' };
    value.area = { x: a.x, y: a.y, z: a.z };
  }
  return { ok: true, value };
}

export function createAmbient(scene: Scene, cfg: AmbientConfig): ParticleSystem {
  const p = PRESETS[cfg.kind];
  const [r, g, b] = cfg.color ?? p.color;
  const area = cfg.area ?? p.area;
  const ps = new ParticleSystem('ambient', cfg.count, scene);
  if (typeof document !== 'undefined') ps.particleTexture = dotTexture(scene);
  ps.emitter = Vector3.Zero();
  ps.minEmitBox = new Vector3(area.x[0], area.y[0], area.z[0]);
  ps.maxEmitBox = new Vector3(area.x[1], area.y[1], area.z[1]);
  ps.color1 = new Color4(r, g, b, p.alpha);
  ps.color2 = new Color4(r * 0.8, g * 0.8, b * 0.8, p.alpha * 0.7);
  ps.colorDead = new Color4(r, g, b, 0);
  ps.minSize = p.size[0]; ps.maxSize = p.size[1];
  ps.minLifeTime = p.life[0]; ps.maxLifeTime = p.life[1];
  ps.direction1 = new Vector3(...p.dir1); ps.direction2 = new Vector3(...p.dir2);
  ps.minEmitPower = p.power[0]; ps.maxEmitPower = p.power[1];
  ps.gravity = new Vector3(0, p.gravity, 0);
  ps.minAngularSpeed = -p.spin; ps.maxAngularSpeed = p.spin;
  ps.blendMode = p.additive ? ParticleSystem.BLENDMODE_ADD : ParticleSystem.BLENDMODE_STANDARD;
  // 稳态数量约等于 count：发射率 = 数量 / 平均寿命；预热让开场就铺满
  ps.emitRate = cfg.count / ((p.life[0] + p.life[1]) / 2);
  ps.preWarmCycles = 60;
  ps.preWarmStepOffset = 10;
  ps.start();
  return ps;
}
```

`stage.ts`：`createStage` 的 `opts` 类型加 `ambient?: AmbientConfig | null`，在 `if (opts.post ?? opts.shadows) createPost(...)` 之前加：

```ts
  if (opts.ambient) createAmbient(scene, opts.ambient);
```

并在文件头 `import { createAmbient, type AmbientConfig } from './ambient';`。

`arena-renderer.ts` 第 81 行的 `opts` 类型加 `ambient?: AmbientConfig | null`，第 84 行改为 `createStage(scene, { shadows: effects, scenery: opts.scenery, ambient: opts.ambient })`。

`index.ts` 加 `export { createAmbient, parseAmbient, type AmbientConfig, type AmbientKind } from './ambient';`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm exec vitest run packages/render/test/ambient.test.ts packages/render/test/stage.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/render/src/ambient.ts packages/render/src/stage.ts packages/render/src/arena-renderer.ts packages/render/src/index.ts packages/render/test/ambient.test.ts
git commit -m "feat(render): 场景环境粒子（火星、尘埃、花瓣、萤火）"
```

---

### Task 3: 场景目录读取 `ambient.json` 并接入网页

**Files:**
- Modify: `apps/arena/src/stage-catalog.ts`、`apps/arena/src/play.ts`、`apps/arena/src/replay-ui.ts`、`apps/arena/src/character-ui.ts`
- Create: `stages/meridian-court/ambient.json`、`stages/lantern-quay/ambient.json`
- Test: `apps/arena/test/stage-catalog.test.ts`

**Interfaces:**
- Consumes: Task 2 的 `parseAmbient`、`AmbientConfig`、`ArenaRenderer` 的 `opts.ambient`、`createStage` 的 `ambient`
- Produces:
  - `export function stageAmbient(id: string | null, o?: { reducedMotion?: boolean }): AmbientConfig | null`：解析后的配置；`practice`、未知场景、没有 `ambient.json`、解析失败（`console.warn` 报原因）、`reducedMotion` 为真时返回 `null`。
  - 内部用 `import.meta.glob('../../../stages/*/ambient.json', { eager: true, import: 'default' })` 读取。

- [ ] **Step 1: 写失败的测试**

```ts
// apps/arena/test/stage-catalog.test.ts
import { describe, it, expect, vi } from 'vitest';
import { stageAmbient } from '../src/stage-catalog';

describe('stageAmbient', () => {
  it('两座默认场景都有粒子配置', () => {
    expect(stageAmbient('meridian-court')?.kind).toBeTruthy();
    expect(stageAmbient('lantern-quay')?.kind).toBeTruthy();
  });
  it('练习台、未知场景、减少动态效果时没有粒子', () => {
    expect(stageAmbient('practice')).toBeNull();
    expect(stageAmbient('no-such-stage')).toBeNull();
    expect(stageAmbient('lantern-quay', { reducedMotion: true })).toBeNull();
  });
  it('无参数时跟随默认场景', () => {
    expect(stageAmbient(null)).toEqual(stageAmbient('meridian-court'));
  });
});
```

目前没有测试直接导入 `stage-catalog.ts`。Vitest 基于 Vite，支持 `import.meta.glob`，但 `stage.glb?url` 这类查询在 Node 环境里的行为要以首次运行为准：若导入本文件就报错，把解析逻辑拆成纯函数 `ambientFrom(id, table, o)` 放进新文件 `apps/arena/src/stage-ambient.ts` 单测，`stage-catalog.ts` 只做 glob 组装；同时加一个测试直接读 `stages/*/ambient.json`、用 `parseAmbient` 校验，保证仓库里的配置合法。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm exec vitest run apps/arena/test/stage-catalog.test.ts`
Expected: FAIL，`stageAmbient is not exported`

- [ ] **Step 3: 实现与接线**

`stage-catalog.ts` 追加：

```ts
import { parseAmbient, type AmbientConfig } from '@arena/render';

const ambientRaw = import.meta.glob<unknown>('../../../stages/*/ambient.json', { eager: true, import: 'default' });
const ambients = new Map<string, AmbientConfig>();
for (const [path, raw] of Object.entries(ambientRaw)) {
  const id = path.split('/').at(-2)!;
  const parsed = parseAmbient(raw);
  if (parsed.ok) ambients.set(id, parsed.value);
  else console.warn(t("场景 {0} 的 ambient.json 无效：{1}", id, parsed.error));
}

export function stageAmbient(id: string | null, o: { reducedMotion?: boolean } = {}): AmbientConfig | null {
  if (o.reducedMotion) return null;
  const resolved = resolveStage(id);
  return resolved === 'practice' ? null : ambients.get(resolved) ?? null;
}

export const prefersReducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
```

新文案 `"场景 {0} 的 ambient.json 无效：{1}"` 要在 `apps/arena/src/english.ts` 补英文：`"Stage {0} has an invalid ambient.json: {1}"`（`i18n.test.ts` 会检查缺失的翻译）。

场景 GLB 加载失败时 `loadScenery` 返回 `undefined`、画面退回练习台，粒子也要跟着关：三处调用点在拿到 `scenery` 后写

```ts
const ambient = scenery ? stageAmbient(stage, { reducedMotion: prefersReducedMotion() }) : null;
```

- `play.ts`：`new ArenaRenderer(scene, assets, { scenery, ambient, fx: …, onDanger: flash, sound: sharedSound() })`，`stage` 用该文件里已有的 `o.stage`。
- `replay-ui.ts`：同上，`stage` 是 `load(raw, stage)` 的参数。
- `character-ui.ts`：`createStage(scene, { shadows: true, scenery, ambient })`，`stage` 是 `q.get('stage')`。
- `preview-mode.ts`、`blind-ui.ts` 不改（统一练习背景，不加粒子）。

两份配置：

```json
// stages/meridian-court/ambient.json —— 日落山风里的细尘
{ "kind": "dust", "count": 140, "color": [1, 0.86, 0.7] }
```

```json
// stages/lantern-quay/ambient.json —— 河面萤火
{ "kind": "fireflies", "count": 90 }
```

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm exec vitest run apps/arena/test`
Expected: PASS（含 `i18n.test.ts`）

- [ ] **Step 5: 提交**

```bash
git add apps/arena/src/stage-catalog.ts apps/arena/src/play.ts apps/arena/src/replay-ui.ts apps/arena/src/character-ui.ts apps/arena/src/english.ts apps/arena/test/stage-catalog.test.ts stages/meridian-court/ambient.json stages/lantern-quay/ambient.json
git commit -m "feat(arena): 对战、回放、角色页按场景加载环境粒子"
```

---

### Task 4: PBR 下的场景核对与调整

这一步是美术迭代，没有能先写的失败测试；按下面的步骤截图核对，改完再跑 Task 1 的验收。

**Files:**
- Modify（视核对结果）：`stages/meridian-court/build.py`、`stages/lantern-quay/build.py`，重新导出对应的 `stage.glb`、`preview.jpg`；必要时调 `stages/*/ambient.json`

- [ ] **Step 1: 截对照图**

`pnpm arena` 起开发服务器，在内置浏览器打开同一场回放（取 `apps/arena/public` 里任一已发布回放），每座场景 × `look=classic|pbr|toon` 各截三张：开场双人中景、一方贴墙角、大招或 KO 推近。共 2 × 3 × 3 = 18 张，存仓库外（例如 `E:/fg-scratch/s3stage/`）。

- [ ] **Step 2: 按清单逐项核对（PBR 为主，classic 和 toon 不得变差）**

1. 地面不发黑、不过曝；石板、木板纹理在 ACES 下仍可辨。
2. 发光材质（照水灯市的河灯、灯笼，子午台的日轮）在 Bloom 阈值 0.85 下不糊成大片光晕，不晃到角色。
3. 角色剪影在中景、远景前清楚：两侧轮廓光勾出的边不被背景同色吞掉。
4. SSAO 不在远景卡片边缘产生黑边。
5. 环境粒子不挡脸、不抢眼：近景推镜时粒子在角色后方。

- [ ] **Step 3: 调整**

- 发光过曝：在场景 `build.py` 里降对应材质的 `Emission Strength`（不改颜色），用 Blender 4.5 重新导出：

  ```sh
  blender --background --python-exit-code 1 --python stages/lantern-quay/build.py
  ```

  （子午台同理。）

- 地面过暗或过亮：调地面材质的 `Base Color` 明度或 `Roughness`，不在渲染层给场景单独加光，保持“灯光归宿主”。
- 粒子太显眼：调 `ambient.json` 的 `count` 或 `color`。
- 改完重截 PBR 与 classic 两组图对比，确认 classic 没有变差；更新 `stages/<id>/preview.jpg`（PBR 画面）。

- [ ] **Step 4: 回归**

Run: `pnpm --filter @arena/app check-stages && pnpm test && pnpm typecheck`
Expected: 全部通过

- [ ] **Step 5: 提交**

```bash
git add stages/meridian-court/build.py stages/meridian-court/stage.glb stages/meridian-court/preview.jpg stages/lantern-quay/build.py stages/lantern-quay/stage.glb stages/lantern-quay/preview.jpg stages/meridian-court/ambient.json stages/lantern-quay/ambient.json
git commit -m "art(stages): 按 PBR 画面调整场景发光与地面"
```

只 `git add` 实际改动过的文件；没改的场景不提交。

---

### Task 5: 文档与记忆

**Files:**
- Modify: `docs/specs/2026-12-03-modular-stages.md`、`docs/specs/2026-12-07-s3-season-plan.md`、`docs/project-memory/README.md`、`docs/eval/2026-12-07-render-look-comparison.md`

- [ ] **Step 1: 场景设计文档加一节“S3 舞台美化（2026-12-xx）”**

写结论，不贴截图路径：

- 场景验收命令 `pnpm --filter @arena/app check-stages`，检查项和暂定上限（链接 `apps/arena/scripts/stage-check.ts`）；如果 Task 1 调过阈值，写明理由。
- `stages/<id>/ambient.json` 的格式（kind / count / color / area）、四种预设、为什么放在战线后方、预览和盲评不加粒子、减少动态效果时关闭。
- Task 4 的核对结论：每座场景改了什么、PBR 与 classic 的取舍。
- 外部生成的静态资产（Tripo 路径 A）以后放进场景时，必须过同一道验收；本次未接入。

- [ ] **Step 2: 其他文档**

- 赛季计划 P1 表 T6 标“已完成”，链接本计划。
- 渲染对照记录（`render-look-comparison.md`）补一句：场景在 PBR 下已核对（T5 复审第 4 条结案），链接场景设计文档新节。
- 项目记忆索引“新增战斗背景、替换擂台或设计场景题时”那一条补：新增场景先跑 `check-stages`，环境粒子写 `ambient.json`。

- [ ] **Step 3: 提交**

```bash
git add docs/specs/2026-12-03-modular-stages.md docs/specs/2026-12-07-s3-season-plan.md docs/project-memory/README.md docs/eval/2026-12-07-render-look-comparison.md
git commit -m "docs: 记录 S3 舞台验收、环境粒子与 PBR 调整"
```

---

## 完成标准

- `pnpm test`、`pnpm typecheck`、`pnpm --filter @arena/app check-stages` 全部通过。
- 两座场景在 PBR、classic、toon 下各截图核对过，结论写进场景设计文档。
- 回放切换、练习台、加载失败、减少动态效果几种情况下粒子行为正确（Task 2、3 的测试）。
- 合并后 `pnpm --filter @arena/app build`，`arena_render_preview` 用到的前端产物随之更新（预览页不加粒子，截图不受影响）。
