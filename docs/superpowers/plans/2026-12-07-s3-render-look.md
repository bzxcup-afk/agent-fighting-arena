# S3 渲染层补强（T5）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给渲染器加上可切换的「画面风格」（look）：在现状 `classic` 之外，新增写实补强 `pbr`（程序生成的环境反射、ACES 色调映射、SSAO、轻 Bloom、放开金属度）和卡通对照 `toon`（描边 + 平光）。用同一批角色截图对比后，由用户选定默认风格。

**Architecture:** 新文件 `look.ts` 集中定义三套风格参数，并提供模块级的“当前风格”（`setLook` / `currentLook`）。网页入口 `main.ts` 从 `?look=` 读取风格。`createStage` 按当前风格设置灯光、色调映射、环境贴图和后处理；`FighterView` 按风格的 `metalCap` 处理金属度。环境贴图用纯函数按像素生成 6 个面，再交给 `RawCubeTexture`，不引入任何外部文件。只改画面，不碰模拟，回放检查点不受影响。

**Tech Stack:** TypeScript、Babylon.js 8.56（`@babylonjs/core`）、Vitest（`NullEngine`）。

**Spec:** [S3 赛季计划](../../specs/2026-12-07-s3-season-plan.md) T5；[外观美化方案](../../specs/2026-12-07-visual-appearance-upgrade-options.md) 方案 1A / 1B。

## Global Constraints

- 只改 `packages/render`、`apps/arena/src/main.ts`，以及 `packages/eval`（给截图命令加 `--look`）。不改 `packages/sim`、`packages/spec`、`packages/bake`。
- 不引入外部贴图、模型、字体等文件；环境贴图在运行时按像素生成。
- 默认风格在用户拍板之前保持 `classic`，画面和现状逐像素无关地“看起来一样”：`classic` 的所有参数等于当前代码里的数值（半球光 0.55、主光 0.9、轮廓光 0.45、`METAL_CAP` 0.75、无色调映射、无环境贴图、无后处理）。
- `ScreenTone` 的闪白 / 暗屏照常工作：它们叠加在风格的基础曝光上。
- 所有页面（对战、回放、角色页、预览、盲评）都经过 `createStage`，风格必须一致；盲评截图不能因页面不同而不同。
- 写文件用 LF 行尾。共享主目录有其他会话，单独开工作树（分支 `feat/s3-render-look`）；只 `git add` 具体文件。

## Review Focus

1. **`?look=` 是非法值**（如 `look=abc`）：退回默认风格，不报错、不白屏。Task 1 有测试。
2. **NullEngine / 不支持 WebGL2 的环境**：SSAO 只在 WebGL2 下创建，否则静默跳过；单测在 NullEngine 下创建 `pbr` 舞台不能抛异常。Task 4 有测试。
3. **闪白、暗屏和基础曝光的叠加**：`pbr` 的基础曝光不是 1 时，闪白后回落到基础曝光，不是回落到 1。Task 2 有测试。
4. **多个角色共用材质**：`metalCap` 只能压低，不能把 0.3 的金属度抬高；`pbr` 的上限是 1，等于不压。Task 3 有测试。
5. **截图一致性**：同一个 `look` 下盲评截图命令拍两次，图片尺寸、取景一致。Task 6 的手动验证覆盖。

---

### Task 1: 风格定义与当前风格

**Files:**
- Create: `packages/render/src/look.ts`
- Modify: `packages/render/src/index.ts`
- Test: `packages/render/test/look.test.ts`

**Interfaces:**
- Produces:
  - `type LookId = 'classic' | 'pbr' | 'toon'`
  - `interface Look { id: LookId; hemi: number; sun: number; rim: number; exposure: number; contrast: number; toneMapping: boolean; environment: number /* 0 = 不用环境贴图，否则 environmentIntensity */; metalCap: number; ssao: boolean; bloom: { threshold: number; weight: number } | null; outline: { width: number; color: [number, number, number] } | null }`
  - `const LOOKS: Record<LookId, Look>`、`const DEFAULT_LOOK: LookId`
  - `parseLook(v: string | null | undefined): LookId`
  - `setLook(id: LookId): void`、`currentLook(): Look`

- [ ] **Step 1: 写失败的测试**

```ts
// packages/render/test/look.test.ts
import { afterEach, describe, expect, it } from 'vitest';
import { currentLook, DEFAULT_LOOK, LOOKS, parseLook, setLook } from '../src/look';

afterEach(() => setLook(DEFAULT_LOOK));

describe('画面风格', () => {
  it('classic 等于现状的数值', () => {
    const c = LOOKS.classic;
    expect([c.hemi, c.sun, c.rim, c.metalCap, c.exposure]).toEqual([0.55, 0.9, 0.45, 0.75, 1]);
    expect(c.toneMapping).toBe(false);
    expect(c.environment).toBe(0);
    expect(c.ssao).toBe(false);
    expect(c.bloom).toBeNull();
    expect(c.outline).toBeNull();
  });
  it('拍板前默认仍是 classic', () => {
    expect(DEFAULT_LOOK).toBe('classic');
    expect(currentLook().id).toBe('classic');
  });
  it('pbr 打开环境贴图、色调映射，不压金属度', () => {
    const p = LOOKS.pbr;
    expect(p.environment).toBeGreaterThan(0);
    expect(p.toneMapping).toBe(true);
    expect(p.metalCap).toBe(1);
  });
  it('toon 有描边、没有环境贴图', () => {
    expect(LOOKS.toon.outline).not.toBeNull();
    expect(LOOKS.toon.environment).toBe(0);
  });
  it('parseLook：合法值原样返回，非法值和空值退回默认', () => {
    expect(parseLook('pbr')).toBe('pbr');
    expect(parseLook('toon')).toBe('toon');
    expect(parseLook('abc')).toBe(DEFAULT_LOOK);
    expect(parseLook(null)).toBe(DEFAULT_LOOK);
    expect(parseLook(undefined)).toBe(DEFAULT_LOOK);
  });
  it('setLook 改变 currentLook', () => {
    setLook('pbr');
    expect(currentLook().id).toBe('pbr');
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/render/test/look.test.ts`
Expected: FAIL，找不到模块 `../src/look`

- [ ] **Step 3: 实现**

```ts
// packages/render/src/look.ts
/** 画面风格：只影响画面，不影响模拟。classic = S2 及以前的样子；pbr / toon 是 S3 的候选（见 docs/specs/2026-12-07-s3-season-plan.md T5） */
export type LookId = 'classic' | 'pbr' | 'toon';

export interface Look {
  id: LookId;
  /** 半球光、主光、每盏轮廓光的强度 */
  hemi: number;
  sun: number;
  rim: number;
  /** 基础曝光；闪白 / 暗屏叠加在它上面 */
  exposure: number;
  contrast: number;
  /** ACES 色调映射 */
  toneMapping: boolean;
  /** 0 = 不用环境贴图；否则是 scene.environmentIntensity */
  environment: number;
  /** PBR 金属度上限：没有环境贴图时纯金属发黑，要压低；有环境贴图时 1 = 不压 */
  metalCap: number;
  ssao: boolean;
  bloom: { threshold: number; weight: number } | null;
  outline: { width: number; color: [number, number, number] } | null;
}

export const LOOKS: Record<LookId, Look> = {
  classic: { id: 'classic', hemi: 0.55, sun: 0.9, rim: 0.45, exposure: 1, contrast: 1, toneMapping: false, environment: 0, metalCap: 0.75, ssao: false, bloom: null, outline: null },
  pbr: { id: 'pbr', hemi: 0.3, sun: 1.6, rim: 0.7, exposure: 1.1, contrast: 1.15, toneMapping: true, environment: 0.8, metalCap: 1, ssao: true, bloom: { threshold: 0.85, weight: 0.25 }, outline: null },
  toon: { id: 'toon', hemi: 0.8, sun: 0.7, rim: 0.6, exposure: 1, contrast: 1.1, toneMapping: false, environment: 0, metalCap: 0.5, ssao: false, bloom: null, outline: { width: 0.012, color: [0.05, 0.05, 0.08] } },
};

export const DEFAULT_LOOK: LookId = 'classic';

export const parseLook = (v: string | null | undefined): LookId => (v && v in LOOKS ? (v as LookId) : DEFAULT_LOOK);

let current: LookId = DEFAULT_LOOK;
export const setLook = (id: LookId): void => { current = id; };
export const currentLook = (): Look => LOOKS[current];
```

在 `packages/render/src/index.ts` 末尾加 `export * from './look';`。

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm vitest run packages/render/test/look.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/render/src/look.ts packages/render/src/index.ts packages/render/test/look.test.ts
git commit -m "feat(render): 画面风格定义 classic / pbr / toon"
```

---

### Task 2: 基础曝光与色调映射

**Files:**
- Modify: `packages/render/src/screen-tone.ts`
- Modify: `packages/render/src/arena-renderer.ts:93`
- Modify: `packages/render/src/stage.ts`
- Test: `packages/render/test/screen-tone.test.ts`、`packages/render/test/stage.test.ts`

**Interfaces:**
- Consumes: `currentLook()`、`Look`（Task 1）
- Produces:
  - `new ScreenTone(ipc, base = 1)`：`exposure = base + 闪白 − 暗屏`
  - `createStage(scene, opts)` 按 `currentLook()` 设置灯光强度、`imageProcessingConfiguration` 的 `exposure`、`contrast`、`toneMappingEnabled`、`toneMappingType`（ACES）

- [ ] **Step 1: 写失败的测试**

在 `screen-tone.test.ts` 末尾加：

```ts
  it('基础曝光不是 1 时，闪白叠在它上面，回落到基础曝光', () => {
    const ipc = new ImageProcessingConfiguration();
    const t = new ScreenTone(ipc, 1.1);
    expect(ipc.exposure).toBeCloseTo(1.1);
    t.flash(2, 0.4);
    expect(ipc.exposure).toBeCloseTo(1.5);
    t.tick(); t.tick();
    expect(ipc.exposure).toBeCloseTo(1.1);
    t.dim(1, 0.5);
    expect(ipc.exposure).toBeCloseTo(0.6);
    t.reset();
    expect(ipc.exposure).toBeCloseTo(1.1);
  });
```

在 `stage.test.ts` 末尾加（文件顶部补 `import { HemisphericLight, ImageProcessingConfiguration } from '@babylonjs/core';` 和 `import { setLook, DEFAULT_LOOK, LOOKS } from '../src/look';`，`afterEach` 里加 `setLook(DEFAULT_LOOK)`）：

```ts
describe('createStage 画面风格', () => {
  it('classic：灯光强度与现状一致，不开色调映射', () => {
    engine = new NullEngine();
    const scene = new Scene(engine);
    createStage(scene, { shadows: false });
    expect((scene.getLightByName('hemi') as HemisphericLight).intensity).toBeCloseTo(0.55);
    expect(scene.getLightByName('sun')!.intensity).toBeCloseTo(0.9);
    expect(scene.getLightByName('rimL')!.intensity).toBeCloseTo(0.45);
    expect(scene.imageProcessingConfiguration.toneMappingEnabled).toBe(false);
  });
  it('pbr：ACES 色调映射、对比度、灯光按风格', () => {
    setLook('pbr');
    engine = new NullEngine();
    const scene = new Scene(engine);
    createStage(scene, { shadows: false });
    const ipc = scene.imageProcessingConfiguration;
    expect(ipc.toneMappingEnabled).toBe(true);
    expect(ipc.toneMappingType).toBe(ImageProcessingConfiguration.TONEMAPPING_ACES);
    expect(ipc.contrast).toBeCloseTo(LOOKS.pbr.contrast);
    expect(scene.getLightByName('sun')!.intensity).toBeCloseTo(LOOKS.pbr.sun);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/render/test/screen-tone.test.ts packages/render/test/stage.test.ts`
Expected: FAIL（`ScreenTone` 不收 base；pbr 用例的色调映射为 false）

- [ ] **Step 3: 实现**

`screen-tone.ts`：构造函数改为 `constructor(private readonly ipc: ImageProcessingConfiguration, private readonly base = 1) { this.apply(); }`，`exposure` getter 的返回改为 `return this.base + f - d;`，类注释里的“回落到 1”改为“回落到基础曝光”。

`arena-renderer.ts:93`：`this.tone = new ScreenTone(scene.imageProcessingConfiguration, currentLook().exposure);`（从 `./look` 导入 `currentLook`）。

`stage.ts`：在 `createStage` 开头取 `const look = currentLook();`，把 `hemi.intensity = 0.55`、`sun.intensity = 0.9`、`l.intensity = 0.45` 改为 `look.hemi`、`look.sun`、`look.rim`，并在灯光之后加：

```ts
  const ipc = scene.imageProcessingConfiguration;
  ipc.exposure = look.exposure;
  ipc.contrast = look.contrast;
  ipc.toneMappingEnabled = look.toneMapping;
  if (look.toneMapping) ipc.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
```

（从 `@babylonjs/core` 补导入 `ImageProcessingConfiguration`。）

- [ ] **Step 4: 运行渲染包全部测试**

Run: `pnpm vitest run packages/render`
Expected: 全部 PASS（原有 `ScreenTone` 用例不传 base，行为不变）

- [ ] **Step 5: 提交**

```bash
git add packages/render/src/screen-tone.ts packages/render/src/arena-renderer.ts packages/render/src/stage.ts packages/render/test/screen-tone.test.ts packages/render/test/stage.test.ts
git commit -m "feat(render): 舞台按画面风格设置灯光、基础曝光和 ACES 色调映射"
```

---

### Task 3: 程序生成的环境贴图与金属度上限

**Files:**
- Create: `packages/render/src/environment.ts`
- Modify: `packages/render/src/stage.ts`
- Modify: `packages/render/src/fighter-view.ts:21-22, 85-88`
- Test: `packages/render/test/environment.test.ts`、`packages/render/test/fighter-view.test.ts`

**Interfaces:**
- Consumes: `currentLook()`（Task 1）
- Produces:
  - `studioRadiance(dir: [number, number, number]): [number, number, number]`：方向（已归一化，Babylon 世界坐标：+Y 上，镜头在 +Z）→ 线性 RGB 亮度
  - `studioFaces(size: number): Float32Array[]`：按 Babylon 立方体贴图面序（+X、−X、+Y、−Y、+Z、−Z）生成 6 个 RGBA 浮点面
  - `createStudioEnvironment(scene: Scene, intensity: number): BaseTexture | null`：把上面的数据交给 `RawCubeTexture`，设为 `scene.environmentTexture`；引擎不支持浮点纹理时返回 null
  - `METAL_CAP` 保留导出（值仍为 0.75，等于 `LOOKS.classic.metalCap`），`FighterView` 改用 `currentLook().metalCap`

环境的样子（“摄影棚”）：上方偏冷的天光渐变到地平线的中性灰，下方是暗地面；前上方一块柔和的主光区，背后左右各一条窄的轮廓光带（颜色与 `rimL` / `rimR` 一致：左冷右暖）。数值只要求方向关系对，具体亮度在 Task 6 截图对比时再调。

- [ ] **Step 1: 写失败的测试**

```ts
// packages/render/test/environment.test.ts
import { describe, expect, it } from 'vitest';
import { studioFaces, studioRadiance } from '../src/environment';

const lum = (c: [number, number, number]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

describe('摄影棚环境', () => {
  it('上方比下方亮，地面最暗', () => {
    expect(lum(studioRadiance([0, 1, 0]))).toBeGreaterThan(lum(studioRadiance([1, 0, 0])));
    expect(lum(studioRadiance([1, 0, 0]))).toBeGreaterThan(lum(studioRadiance([0, -1, 0])));
  });
  it('前上方的主光区比同高度的侧面亮', () => {
    const key = studioRadiance([0, 0.5, Math.sqrt(0.75)]);
    const side = studioRadiance([Math.sqrt(0.75), 0.5, 0]);
    expect(lum(key)).toBeGreaterThan(lum(side));
  });
  it('背后两条轮廓光带：左冷右暖', () => {
    const l = studioRadiance([-0.7, 0.2, -0.7].map(v => v / Math.hypot(0.7, 0.2, 0.7)) as [number, number, number]);
    const r = studioRadiance([0.7, 0.2, -0.7].map(v => v / Math.hypot(0.7, 0.2, 0.7)) as [number, number, number]);
    expect(l[2]).toBeGreaterThan(l[0]); // 左边偏蓝
    expect(r[0]).toBeGreaterThan(r[2]); // 右边偏橙
  });
  it('6 个面、每面 size² 个 RGBA，数值有限且非负；同参数逐值相同', () => {
    const a = studioFaces(8);
    const b = studioFaces(8);
    expect(a).toHaveLength(6);
    for (const [i, f] of a.entries()) {
      expect(f.length).toBe(8 * 8 * 4);
      expect(f.every(v => Number.isFinite(v) && v >= 0)).toBe(true);
      expect(Array.from(f)).toEqual(Array.from(b[i]!));
    }
  });
});
```

在 `fighter-view.test.ts` 里加一个用例（沿用文件里现成的 `setup()`；顶部导入 `PBRMaterial` 和 `setLook`、`DEFAULT_LOOK`，用例结束 `setLook(DEFAULT_LOOK)`）：

```ts
  it('金属度上限跟随画面风格：classic 压到 0.75，pbr 不压，低金属度不被抬高', async () => {
    const { scene, asset } = await setup();
    const metal = new PBRMaterial('metal', scene); metal.metallic = 1;
    const cloth = new PBRMaterial('cloth', scene); cloth.metallic = 0.3;
    const meshes = asset.meshes.filter(m => m.getTotalVertices() > 0);
    meshes[0]!.material = metal;
    if (meshes[1]) meshes[1].material = cloth;
    setLook('pbr');
    new FighterView(scene, asset, 'p1_');
    const inst = scene.materials.filter(m => m instanceof PBRMaterial) as PBRMaterial[];
    expect(Math.max(...inst.map(m => m.metallic ?? 0))).toBeCloseTo(1);
    setLook(DEFAULT_LOOK);
    new FighterView(scene, asset, 'p2_');
    expect(cloth.metallic).toBeCloseTo(0.3);
  });
```

> 注意：`FighterView` 改的是实例化后的材质。如果实例化共用原材质，上面的断言要按实际情况改成检查 `v.root.getChildMeshes()` 的材质。写测试前先读 `fighter-view.ts` 的构造函数确认。

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/render/test/environment.test.ts packages/render/test/fighter-view.test.ts`
Expected: FAIL（模块不存在；pbr 下金属度仍被压到 0.75）

- [ ] **Step 3: 实现 `environment.ts`**

```ts
// packages/render/src/environment.ts
import { Constants, RawCubeTexture, type BaseTexture, type Scene } from '@babylonjs/core';

type V3 = [number, number, number];
const smooth = (e0: number, e1: number, x: number) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (v: V3): V3 => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };

const SKY: V3 = [0.55, 0.62, 0.75];
const HORIZON: V3 = [0.35, 0.35, 0.36];
const GROUND: V3 = [0.05, 0.05, 0.06];
const KEY_DIR = norm([0, 0.5, 0.87]);
const KEY: V3 = [2.2, 2.1, 2.0];
const RIM_L_DIR = norm([-0.7, 0.2, -0.7]);
const RIM_R_DIR = norm([0.7, 0.2, -0.7]);
const RIM_L: V3 = [0.9, 1.15, 1.5];
const RIM_R: V3 = [1.5, 1.15, 0.85];

/** 方向 → 线性 RGB：摄影棚式的环境，只用于反射和环境漫反射 */
export function studioRadiance(dir: V3): V3 {
  const y = dir[1];
  let c = y >= 0 ? lerp3(HORIZON, SKY, smooth(0, 0.8, y)) : lerp3(HORIZON, GROUND, smooth(0, 0.25, -y));
  const add = (light: V3, ldir: V3, width: number) => {
    const k = smooth(1 - width, 1, dot(dir, ldir));
    c = [c[0] + light[0] * k, c[1] + light[1] * k, c[2] + light[2] * k];
  };
  add(KEY, KEY_DIR, 0.25);
  add(RIM_L, RIM_L_DIR, 0.08);
  add(RIM_R, RIM_R_DIR, 0.08);
  return c;
}

/** Babylon 立方体贴图面序 +X −X +Y −Y +Z −Z；(u, v) ∈ [−1, 1]，v 向下 */
const FACE_DIR: ((u: number, v: number) => V3)[] = [
  (u, v) => [1, -v, -u], (u, v) => [-1, -v, u],
  (u, v) => [u, 1, v], (u, v) => [u, -1, -v],
  (u, v) => [u, -v, 1], (u, v) => [-u, -v, -1],
];

export function studioFaces(size: number): Float32Array[] {
  return FACE_DIR.map(fd => {
    const out = new Float32Array(size * size * 4);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const c = studioRadiance(norm(fd(((i + 0.5) / size) * 2 - 1, ((j + 0.5) / size) * 2 - 1)));
      out.set([c[0], c[1], c[2], 1], (j * size + i) * 4);
    }
    return out;
  });
}

const SIZE = 64;

/** 设为 scene.environmentTexture；不支持浮点纹理的引擎返回 null（保持没有环境贴图的样子） */
export function createStudioEnvironment(scene: Scene, intensity: number): BaseTexture | null {
  const caps = scene.getEngine().getCaps();
  if (!caps.textureFloat) return null;
  const tex = new RawCubeTexture(scene, studioFaces(SIZE), SIZE, Constants.TEXTUREFORMAT_RGBA, Constants.TEXTURETYPE_FLOAT, true);
  tex.gammaSpace = false;
  scene.environmentTexture = tex;
  scene.environmentIntensity = intensity;
  return tex;
}
```

> `FACE_DIR` 的轴向约定以 Babylon 的 `RawCubeTexture` 为准：实现后在 Task 6 的截图里核对“上方亮、背后两条光带”。若上下或左右颠倒，只改 `FACE_DIR`，`studioRadiance` 的测试不受影响。

- [ ] **Step 4: 接到舞台和角色**

`stage.ts` 在色调设置之后加：

```ts
  if (look.environment > 0) createStudioEnvironment(scene, look.environment);
```

`fighter-view.ts`：保留 `export const METAL_CAP = 0.75;`（注释改为“classic 风格的金属度上限，见 look.ts”），构造函数里那一行改为：

```ts
    const cap = currentLook().metalCap;
    for (const m of this.root.getChildMeshes()) {
      const mat = m.material;
      if (mat instanceof PBRMaterial && (mat.metallic ?? 1) > cap) mat.metallic = cap;
    }
```

- [ ] **Step 5: 运行渲染包全部测试**

Run: `pnpm vitest run packages/render`
Expected: 全部 PASS

- [ ] **Step 6: 提交**

```bash
git add packages/render/src/environment.ts packages/render/src/stage.ts packages/render/src/fighter-view.ts packages/render/test/environment.test.ts packages/render/test/fighter-view.test.ts
git commit -m "feat(render): pbr 风格用程序生成的摄影棚环境贴图，金属度上限跟随风格"
```

---

### Task 4: 后处理（SSAO、Bloom）与描边

**Files:**
- Create: `packages/render/src/post.ts`
- Modify: `packages/render/src/stage.ts`
- Modify: `packages/render/src/arena-renderer.ts:86-87`
- Test: `packages/render/test/post.test.ts`

**Interfaces:**
- Consumes: `Look`、`currentLook()`（Task 1）
- Produces:
  - `createPost(scene: Scene, camera: Camera, look: Look): { ssao: boolean; bloom: boolean }`：按风格建后处理，返回实际启用了什么
  - `applyOutline(meshes: AbstractMesh[], look: Look): void`：`look.outline` 非空时给网格开 `renderOutline`
  - `createStage` 的 `opts` 增加 `post?: boolean`（缺省等于 `shadows`）

- [ ] **Step 1: 写失败的测试**

```ts
// packages/render/test/post.test.ts
import { afterEach, describe, expect, it } from 'vitest';
import { FreeCamera, MeshBuilder, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { LOOKS } from '../src/look';
import { applyOutline, createPost } from '../src/post';

let engine: NullEngine | null = null;
afterEach(() => { engine?.dispose(); engine = null; });
const setup = () => { engine = new NullEngine(); const scene = new Scene(engine); return { scene, cam: new FreeCamera('c', Vector3.Zero(), scene) }; };

describe('后处理', () => {
  it('classic 什么都不建', () => {
    const { scene, cam } = setup();
    expect(createPost(scene, cam, LOOKS.classic)).toEqual({ ssao: false, bloom: false });
    expect(scene.postProcessRenderPipelineManager.supportedPipelines).toHaveLength(0);
  });
  it('pbr 在 NullEngine（非 WebGL2）下跳过 SSAO、不抛异常，Bloom 照建', () => {
    const { scene, cam } = setup();
    const r = createPost(scene, cam, LOOKS.pbr);
    expect(r.ssao).toBe(false);
    expect(r.bloom).toBe(true);
  });
  it('toon 给网格开描边；classic 不开', () => {
    const { scene } = setup();
    const a = MeshBuilder.CreateBox('a', {}, scene);
    const b = MeshBuilder.CreateBox('b', {}, scene);
    applyOutline([a], LOOKS.toon);
    applyOutline([b], LOOKS.classic);
    expect(a.renderOutline).toBe(true);
    expect(a.outlineWidth).toBeCloseTo(LOOKS.toon.outline!.width);
    expect(b.renderOutline).toBe(false);
  });
});
```

> NullEngine 报告的 `webGLVersion` 若是 2，SSAO 那条断言会失败：此时把 `createPost` 的条件改成 `look.ssao && engine.webGLVersion >= 2 && !(engine instanceof NullEngine)`，不要改测试的意图（无 GPU 环境下不建 SSAO、不抛异常）。`DefaultRenderingPipeline` 在 NullEngine 下若抛异常，同样用这个条件跳过，并把 Bloom 那条断言改成 `bloom: false`。

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/render/test/post.test.ts`
Expected: FAIL，找不到模块 `../src/post`

- [ ] **Step 3: 实现**

```ts
// packages/render/src/post.ts
import { Color3, DefaultRenderingPipeline, SSAO2RenderingPipeline, type AbstractMesh, type Camera, type Scene } from '@babylonjs/core';
import type { Look } from './look';

/** 按风格建后处理。色调映射和曝光留在 scene.imageProcessingConfiguration（ScreenTone 改的就是它），管线不接管 */
export function createPost(scene: Scene, camera: Camera, look: Look): { ssao: boolean; bloom: boolean } {
  let ssao = false;
  let bloom = false;
  if (look.ssao && scene.getEngine().webGLVersion >= 2) {
    const p = new SSAO2RenderingPipeline('ssao', scene, { ssaoRatio: 0.5, blurRatio: 1 }, [camera]);
    p.radius = 0.6;
    p.totalStrength = 1.1;
    p.samples = 16;
    ssao = true;
  }
  if (look.bloom) {
    const p = new DefaultRenderingPipeline('post', true, scene, [camera]);
    p.imageProcessingEnabled = false;
    p.bloomEnabled = true;
    p.bloomThreshold = look.bloom.threshold;
    p.bloomWeight = look.bloom.weight;
    p.bloomKernel = 48;
    p.fxaaEnabled = true;
    bloom = true;
  }
  return { ssao, bloom };
}

export function applyOutline(meshes: AbstractMesh[], look: Look): void {
  if (!look.outline) return;
  const [r, g, b] = look.outline.color;
  for (const m of meshes) {
    m.renderOutline = true;
    m.outlineWidth = look.outline.width;
    m.outlineColor = new Color3(r, g, b);
  }
}
```

`stage.ts`：`opts` 类型加 `post?: boolean`；在建好相机之后、`return` 之前：

```ts
  if (opts.post ?? opts.shadows) createPost(scene, camera, look);
```

`arena-renderer.ts`：建好 `this.views` 之后加

```ts
    for (const v of this.views) applyOutline(v.root.getChildMeshes(), currentLook());
```

其他直接用 `createStage` + `FighterView` 的页面（`apps/arena/src/character-ui.ts`、`preview-mode.ts`、`blind-ui.ts`）在创建 `FighterView` 后同样调用 `applyOutline(fv.root.getChildMeshes(), currentLook())`。用 `grep -n "new FighterView" apps/arena/src` 找全调用点。

- [ ] **Step 4: 运行测试与类型检查**

Run: `pnpm vitest run packages/render && pnpm -r exec tsc --noEmit`
Expected: 全部 PASS，没有类型错误（若仓库的类型检查命令不同，以根目录 `package.json` 的脚本为准）

- [ ] **Step 5: 提交**

```bash
git add packages/render/src/post.ts packages/render/src/stage.ts packages/render/src/arena-renderer.ts packages/render/test/post.test.ts apps/arena/src/character-ui.ts apps/arena/src/preview-mode.ts apps/arena/src/blind-ui.ts
git commit -m "feat(render): pbr 风格加 SSAO 与 Bloom，toon 风格加描边"
```

---

### Task 5: 网页 `?look=` 参数与截图命令 `--look`

**Files:**
- Modify: `apps/arena/src/main.ts`（读取 `q` 之后、路由之前）
- Modify: `packages/eval/src/blind-shots.ts:71, 152`
- Modify: `packages/eval/src/cli.ts`（`blind-shots` 分支和用法说明第 28 行）
- Test: `packages/eval/test/` 下现有的 blind-shots 测试文件（用 `grep -rln "captureBlindShots\|blind-shots" packages/eval/test` 找到）

**Interfaces:**
- Consumes: `parseLook`、`setLook`（Task 1）
- Produces: `captureBlindShots(..., { look?: LookId })` 在页面地址后追加 `&look=<id>`；CLI `pnpm eval blind-shots <cfg> --look pbr --out <目录>`

- [ ] **Step 1: 写失败的测试**

如果现有测试里有拼接页面地址的断言，照它的写法加一条：传 `look: 'pbr'` 时地址里含 `&look=pbr`，不传时不含 `look=`。若现有测试不覆盖地址拼接，把拼地址抽成导出函数再测：

```ts
// packages/eval/src/blind-shots.ts 新增导出
export const shotUrl = (baseUrl: string, campaign: string, id: string, view: string, look?: string) =>
  `${baseUrl}/?mode=preview&blind=${encodeURIComponent(campaign)}&p1=${encodeURIComponent(id)}&view=${view}&clean=1${look ? `&look=${look}` : ''}`;
```

```ts
// packages/eval/test/blind-shots-url.test.ts
import { describe, expect, it } from 'vitest';
import { shotUrl } from '../src/blind-shots';

describe('shotUrl', () => {
  it('不传 look 时地址与以前相同', () => {
    expect(shotUrl('http://x', 's2', 'a/b', 'hero')).toBe('http://x/?mode=preview&blind=s2&p1=a%2Fb&view=hero&clean=1');
  });
  it('传 look 时追加 &look=', () => {
    expect(shotUrl('http://x', 's2', 'a', 'hero', 'pbr')).toMatch(/&look=pbr$/);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/eval/test/blind-shots-url.test.ts`
Expected: FAIL，`shotUrl` 未导出

- [ ] **Step 3: 实现**

- `blind-shots.ts`：加上 `shotUrl`；选项类型（第 71 行附近）加 `look?: 'classic' | 'pbr' | 'toon'`；第 152 行改为 `const url = shotUrl(baseUrl, campaign, e.id, view, opts.look);`。
- `cli.ts`：`parseArgs` 的选项里加 `look: { type: 'string' }`（照现有 `view` 的写法）；`blind-shots` 分支校验 `look` 只能是 `classic|pbr|toon`，传给 `captureBlindShots`；用法说明第 28 行补 `[--look classic|pbr|toon]`。
- `main.ts`：`const q = new URLSearchParams(location.search);` 之后加 `setLook(parseLook(q.get('look')));`（从 `@arena/render` 导入）。

- [ ] **Step 4: 运行测试**

Run: `pnpm vitest run packages/eval packages/render`
Expected: 全部 PASS

- [ ] **Step 5: 提交**

```bash
git add apps/arena/src/main.ts packages/eval/src/blind-shots.ts packages/eval/src/cli.ts packages/eval/test/blind-shots-url.test.ts
git commit -m "feat(arena,eval): 网页支持 ?look= 切换画面风格，盲评截图命令支持 --look"
```

---

### Task 6: 对照截图与调参（交给用户拍板）

**Files:**
- Create: `docs/eval/2026-12-xx-render-look-comparison.md`（日期用实际完成日）
- 可能修改：`packages/render/src/look.ts`、`packages/render/src/environment.ts` 的数值

- [ ] **Step 1: 启动网页**

用预览工具启动竞技场开发服务器（`.claude/launch.json` 里的竞技场配置；没有就按 `apps/arena/README.md` 的端口添加）。

- [ ] **Step 2: 浏览器里逐页检查三种风格**

对 `look=classic`、`look=pbr`、`look=toon` 各打开：角色页（选一个金属系作品，如 S2 codex 系，和一个布衣系作品，如 S2 opus 铁潮）、一场 S2 回放的大招帧、预览页 `view=hero`。检查：
- 控制台没有报错（特别是 `RawCubeTexture`、`SSAO2RenderingPipeline` 相关）；
- `pbr`：上方亮、背后两条轮廓光带的方向正确（不对就改 `FACE_DIR`），金属不再发黑，暗部没有糊成一片；
- `toon`：描边粗细在全景镜头和角色页近景下都合适；
- 大招暗屏、命中闪白在三种风格下都正常；
- 帧率：对战页 `pbr` 下仍能稳定 60 fps（开发者工具 Performance 面板或渲染器自带计数）。若掉帧，先把 `ssaoRatio` 降到 0.33、`samples` 降到 8。

- [ ] **Step 3: 拍对照图**

```bash
pnpm eval blind-shots eval/campaigns/<S2 正式战役配置>.json --look classic --out E:/fg-scratch/look/classic
pnpm eval blind-shots eval/campaigns/<S2 正式战役配置>.json --look pbr --out E:/fg-scratch/look/pbr
pnpm eval blind-shots eval/campaigns/<S2 正式战役配置>.json --look toon --out E:/fg-scratch/look/toon
```

（战役配置文件名用 `ls eval/campaigns` 查；截图放仓库外，不进 git。）

- [ ] **Step 4: 写对照记录**

在 `docs/eval/` 下新建对照记录：每种风格挑 3–4 个代表作品的图（金属、布衣、半透明、带发光件各一），写清每种风格的优缺点、帧率、调过的数值。图片只给路径，不进 git。

- [ ] **Step 5: 提交并请用户选默认风格**

```bash
git add docs/eval/2026-12-xx-render-look-comparison.md packages/render/src/look.ts packages/render/src/environment.ts
git commit -m "docs(eval): 画面风格 classic / pbr / toon 对照"
```

用户选定后：把 `DEFAULT_LOOK` 改成选中的风格，更新 Task 1 里“拍板前默认仍是 classic”的测试为新默认值，在 [S3 赛季计划](../../specs/2026-12-07-s3-season-plan.md) §6 待定问题 2 记下结论，并在项目记忆 [竞技场网页视觉风格](../../project-memory/arena-ui-style.md) 或索引里加一行。盲评截图要用同一风格重拍，S2 已有的盲评票不受影响（票是在当时的画面下投的，记录里注明）。
