import type { FxEmitter, FxProjectileEmitter, FxStyle } from '@arena/spec';

export type ParticleTextureKind = 'dot' | 'streak' | 'smoke';
export type ParticleBlendKind = 'add' | 'standard';
export type ParticleBillboardKind = 'all' | 'stretched';

export interface ParticleColorStop {
  t: number;
  hex: string;
  alpha: number;
}

export interface ParticleParams {
  style: FxStyle;
  texture: ParticleTextureKind;
  blendMode: ParticleBlendKind;
  billboardMode: ParticleBillboardKind;
  count: number;
  emitRate: number;
  gravity: [number, number, number];
  minSize: number;
  maxSize: number;
  minScaleX: number;
  maxScaleX: number;
  minScaleY: number;
  maxScaleY: number;
  minLifeTime: number;
  maxLifeTime: number;
  minEmitPower: number;
  maxEmitPower: number;
  color1: string;
  color2: string;
  colorDead: string;
  colorDeadAlpha: number;
  sizeGradients: [number, number][] | null;
  colorGradients: ParticleColorStop[] | null;
  angularSpeed: [number, number];
  jitter: number;
}

type EmitterLike = Pick<FxEmitter, 'style' | 'colors' | 'count' | 'lifetime' | 'speed' | 'size' | 'shape'>;

function buildColorGradients(colors: readonly string[], peakAlpha: number): ParticleColorStop[] {
  if (colors.length >= 3) {
    return [
      { t: 0, hex: colors[0]!, alpha: peakAlpha },
      { t: 0.45, hex: colors[1]!, alpha: peakAlpha * 0.9 },
      { t: 0.85, hex: colors[2]!, alpha: peakAlpha * 0.45 },
      { t: 1, hex: colors[2]!, alpha: 0 },
    ];
  }
  return [
    { t: 0, hex: colors[0]!, alpha: peakAlpha },
    { t: 0.6, hex: colors[1]!, alpha: peakAlpha * 0.85 },
    { t: 1, hex: colors[1]!, alpha: 0 },
  ];
}

/** 将 fx.json 发射器配置转为 Babylon 无关的粒子参数（S2 的 glow / 缺省保持逐项一致） */
export function particleParams(e: EmitterLike | FxProjectileEmitter, low: boolean): ParticleParams {
  const style: FxStyle = e.style ?? 'glow';
  const count = low ? Math.max(1, Math.ceil(e.count / 2)) : e.count;
  const s = e.size / 1000;
  const life = e.lifetime / 60;
  const spd = e.speed / 1000;
  const c0 = e.colors[0]!;
  const c1 = e.colors[1]!;
  const cDead = e.colors[2] ?? c1;
  const base: ParticleParams = {
    style,
    texture: 'dot',
    blendMode: 'add',
    billboardMode: 'all',
    count,
    emitRate: (count * 60) / e.lifetime,
    gravity: [0, 0, 0],
    minSize: s * 0.6,
    maxSize: s,
    minScaleX: 1,
    maxScaleX: 1,
    minScaleY: 1,
    maxScaleY: 1,
    minLifeTime: life * 0.6,
    maxLifeTime: life,
    minEmitPower: spd * 0.5,
    maxEmitPower: spd,
    color1: c0,
    color2: c1,
    colorDead: cDead,
    colorDeadAlpha: 0,
    sizeGradients: null,
    colorGradients: null,
    angularSpeed: [0, 0],
    jitter: 0,
  };

  if (style === 'glow') return base;

  if (style === 'spark') {
    return {
      ...base,
      texture: 'streak',
      billboardMode: 'stretched',
      gravity: [0, -9.8, 0],
      minSize: s * 0.45,
      maxSize: s * 0.9,
      minScaleX: 0.65,
      maxScaleX: 1.0,
      minScaleY: 2.0,
      maxScaleY: 3.5,
      minLifeTime: life * 0.6 * 0.5,
      maxLifeTime: life * 0.5,
      minEmitPower: spd * 0.65,
      maxEmitPower: spd * 1.15,
    };
  }

  if (style === 'flame') {
    return {
      ...base,
      texture: 'smoke',
      gravity: [0, 4.5, 0],
      minEmitPower: spd * 0.35,
      maxEmitPower: spd * 0.75,
      sizeGradients: [
        [0, s * 0.85],
        [0.45, s * 1.35],
        [1, s * 1.75],
      ],
      colorGradients: buildColorGradients(e.colors, 0.95),
      angularSpeed: [-1.5, 1.5],
    };
  }

  if (style === 'electric') {
    const maxFrames = Math.min(e.lifetime, 6);
    const eLife = maxFrames / 60;
    return {
      ...base,
      texture: 'streak',
      billboardMode: 'stretched',
      minScaleX: 0.65,
      maxScaleX: 1.0,
      minScaleY: 1.6,
      maxScaleY: 2.8,
      minLifeTime: Math.max(1 / 60, eLife * 0.5),
      maxLifeTime: eLife,
      emitRate: (count * 60) / maxFrames,
      colorGradients: [
        { t: 0, hex: c0, alpha: 1 },
        { t: 0.45, hex: c1, alpha: 0.35 },
        { t: 0.7, hex: c0, alpha: 0.95 },
        { t: 1, hex: cDead, alpha: 0 },
      ],
      jitter: Math.max(0.03, s * 0.6),
    };
  }

  // smoke
  return {
    ...base,
    texture: 'smoke',
    blendMode: 'standard',
    gravity: [0, 1.2, 0],
    minEmitPower: spd * 0.25,
    maxEmitPower: spd * 0.5,
    sizeGradients: [
      [0, s * 0.9],
      [0.5, s * 1.5],
      [1, s * 2.2],
    ],
    colorGradients: buildColorGradients(e.colors, 0.75),
    angularSpeed: [-0.6, 0.6],
  };
}
