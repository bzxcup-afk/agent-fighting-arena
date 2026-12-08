import { Color4, ParticleSystem, Vector3, type Scene } from '@babylonjs/core';
import { dotTexture } from './effects';

/** 画面用的环境粒子，独立于战斗和回放时间。 */
export type AmbientKind = 'embers' | 'dust' | 'petals' | 'fireflies';
type Range = [number, number];
type Triple = [number, number, number];
type Area = { x: Range; y: Range; z: Range };

export interface AmbientConfig {
  kind: AmbientKind;
  count: number;
  color?: Triple;
  area?: Area;
}

interface Preset {
  color: Triple;
  area: Area;
  life: Range;
  size: Range;
  dir1: Triple;
  dir2: Triple;
  power: Range;
  gravity: number;
  additive: boolean;
  alpha: number;
  spin: number;
}

const BACK: Range = [-8, -1.5];
const PRESETS: Record<AmbientKind, Preset> = {
  embers: {
    color: [1, 0.55, 0.2], area: { x: [-9, 9], y: [0, 1], z: BACK }, life: [4, 7], size: [0.02, 0.05],
    dir1: [-0.2, 1, -0.1], dir2: [0.2, 1, 0], power: [0.3, 0.6], gravity: 0.05, additive: true, alpha: 1, spin: 0,
  },
  dust: {
    color: [0.9, 0.85, 0.75], area: { x: [-9, 9], y: [0.2, 4], z: BACK }, life: [8, 12], size: [0.02, 0.06],
    dir1: [-0.1, -0.05, -0.05], dir2: [0.1, 0.05, 0], power: [0.05, 0.15], gravity: 0, additive: false, alpha: 0.35, spin: 0,
  },
  petals: {
    color: [1, 0.75, 0.85], area: { x: [-9, 9], y: [3, 6], z: BACK }, life: [6, 9], size: [0.05, 0.09],
    dir1: [0.3, -0.6, -0.1], dir2: [0.6, -0.4, 0], power: [0.4, 0.8], gravity: -0.05, additive: false, alpha: 0.9, spin: 2,
  },
  fireflies: {
    color: [0.85, 1, 0.5], area: { x: [-9, 9], y: [0.3, 3], z: BACK }, life: [2, 4], size: [0.03, 0.06],
    dir1: [-0.3, -0.2, -0.1], dir2: [0.3, 0.3, 0], power: [0.1, 0.3], gravity: 0, additive: true, alpha: 1, spin: 0,
  },
};

const range = (r: unknown): r is Range =>
  Array.isArray(r) && r.length === 2 && Number.isFinite(r[0]) && Number.isFinite(r[1]) && r[0] < r[1];
const colorChannel = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

const KEYS = new Set(['kind', 'count', 'color', 'area']);
const AREA_KEYS = new Set(['x', 'y', 'z']);
const unknownKey = (r: Record<string, unknown>, allowed: ReadonlySet<string>) => Object.keys(r).find(k => !allowed.has(k));

export function parseAmbient(raw: unknown): { ok: true; value: AmbientConfig } | { ok: false; error: string } {
  if (!record(raw)) return { ok: false, error: 'ambient.json 要是对象' };
  // 拼错的字段（如 colour）不能被悄悄忽略
  const extra = unknownKey(raw, KEYS);
  if (extra !== undefined) return { ok: false, error: '未知字段 ' + extra + '，只允许 ' + [...KEYS].join(' / ') };
  if (typeof raw.kind !== 'string' || !Object.hasOwn(PRESETS, raw.kind)) {
    return { ok: false, error: 'kind 只能是 ' + Object.keys(PRESETS).join(' / ') };
  }
  if (typeof raw.count !== 'number' || !Number.isInteger(raw.count) || raw.count < 1 || raw.count > 400) {
    return { ok: false, error: 'count 要是 1–400 的整数' };
  }
  const value: AmbientConfig = { kind: raw.kind as AmbientKind, count: raw.count };
  if (raw.color !== undefined) {
    const c = raw.color;
    if (!Array.isArray(c) || c.length !== 3 || !colorChannel(c[0]) || !colorChannel(c[1]) || !colorChannel(c[2])) {
      return { ok: false, error: 'color 要是 0–1 的 [r, g, b]' };
    }
    value.color = [c[0], c[1], c[2]];
  }
  if (raw.area !== undefined) {
    const a = raw.area;
    const extraArea = record(a) ? unknownKey(a, AREA_KEYS) : undefined;
    if (extraArea !== undefined) return { ok: false, error: 'area 的未知字段 ' + extraArea + '，只允许 x / y / z' };
    if (!record(a) || !range(a.x) || !range(a.y) || !range(a.z)) {
      return { ok: false, error: 'area 的 x / y / z 都要是 [小, 大]' };
    }
    if (a.z[1] > -1) return { ok: false, error: 'area.z 上限要 ≤ -1（粒子放在战线后方，不挡角色）' };
    value.area = { x: [...a.x], y: [...a.y], z: [...a.z] };
  }
  return { ok: true, value };
}

export function createAmbient(scene: Scene, cfg: AmbientConfig): ParticleSystem {
  const preset = PRESETS[cfg.kind];
  const [r, g, b] = cfg.color ?? preset.color;
  const { x, y, z } = cfg.area ?? preset.area;
  const ps = new ParticleSystem('ambient', cfg.count, scene);
  if (typeof document !== 'undefined') ps.particleTexture = dotTexture(scene);
  ps.emitter = Vector3.Zero();
  ps.minEmitBox = new Vector3(x[0], y[0], z[0]);
  ps.maxEmitBox = new Vector3(x[1], y[1], z[1]);
  ps.color1 = new Color4(r, g, b, preset.alpha);
  ps.color2 = new Color4(r * 0.8, g * 0.8, b * 0.8, preset.alpha * 0.7);
  ps.colorDead = new Color4(r, g, b, 0);
  [ps.minSize, ps.maxSize] = preset.size;
  [ps.minLifeTime, ps.maxLifeTime] = preset.life;
  // 发射盒贴近 Z=-1 时也安全。粒子只沿 X/Y 活动或向远处漂移。
  ps.direction1 = new Vector3(...preset.dir1);
  ps.direction2 = new Vector3(...preset.dir2);
  [ps.minEmitPower, ps.maxEmitPower] = preset.power;
  ps.gravity = new Vector3(0, preset.gravity, 0);
  ps.minAngularSpeed = -preset.spin;
  ps.maxAngularSpeed = preset.spin;
  ps.blendMode = preset.additive ? ParticleSystem.BLENDMODE_ADD : ParticleSystem.BLENDMODE_STANDARD;
  if (cfg.kind === 'petals') {
    ps.minScaleX = 0.5;
    ps.maxScaleX = 0.75;
  }
  if (cfg.kind === 'fireflies') {
    // 短寿命与随机相位错开每只萤火的轨迹和明暗。
    for (const [age, alpha] of [[0, 0], [0.2, 0.85], [0.43, 0.12], [0.65, 0.7], [1, 0]] as const) {
      ps.addColorGradient(age, new Color4(r, g, b, alpha), new Color4(r, g, b, alpha * 0.5));
    }
    const animate = ps.updateFunction;
    ps.updateFunction = particles => {
      for (const p of particles) {
        const phase = p.age * 1.6 + p.id;
        p.direction.x = 0.075 * Math.sin(phase);
        p.direction.y = 0.06 * Math.cos(phase * 0.8);
      }
      animate(particles);
    };
  }
  // Babylon 按每秒 60 个基准步推进，让寿命和发射率按秒对应。
  ps.updateSpeed = 1 / 60;
  ps.emitRate = cfg.count / ((preset.life[0] + preset.life[1]) / 2);
  ps.preWarmCycles = 60;
  ps.preWarmStepOffset = 10;
  ps.start();
  return ps;
}
