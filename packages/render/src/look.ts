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
  toon: { id: 'toon', hemi: 0.8, sun: 0.7, rim: 0.6, exposure: 1, contrast: 1.1, toneMapping: false, environment: 0, metalCap: 0.5, ssao: false, bloom: null, outline: { width: 0.008, color: [0.05, 0.05, 0.08] } },
};

export const DEFAULT_LOOK: LookId = 'pbr';

export const parseLook = (v: string | null | undefined): LookId => (v && Object.hasOwn(LOOKS, v) ? (v as LookId) : DEFAULT_LOOK);

let current: LookId = DEFAULT_LOOK;
export const setLook = (id: LookId): void => { current = id; };
export const currentLook = (): Look => LOOKS[current];

/**
 * 实际生效的金属度上限。风格要用环境反射（pbr）但场景里没有环境贴图时
 * （设备不支持浮点纹理线性过滤、软件渲染等），纯金属会只剩高光、发黑，退回 classic 的上限。
 */
export const effectiveMetalCap = (look: Look, hasEnvironment: boolean): number =>
  look.environment > 0 && !hasEnvironment ? Math.min(look.metalCap, LOOKS.classic.metalCap) : look.metalCap;
