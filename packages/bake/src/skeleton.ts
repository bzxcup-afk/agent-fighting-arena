import raw from '@arena/blender-kit/skeleton.json';
import rawV2 from '@arena/blender-kit/skeleton-v2.json';
import type { V3 } from './math';

export interface BoneSpec {
  name: string;
  parent: string | null;
  head: number[];
  tail: number[];
  deform: boolean;
  movable?: boolean;
  group?: 'wings' | 'tail';
}
export type SkeletonSpec = { id: string; bones: BoneSpec[] };
export const SKELETON = raw as SkeletonSpec;
/** v2 is opt-in. Runtime and legacy builds continue to use SKELETON (v1). */
export const SKELETON_V2 = rawV2 as SkeletonSpec;

/** Blender（Z 向上，左手 +Y）→ glTF（Y 向上） */
export const toGltf = (v: readonly number[]): V3 => [v[0]!, v[2]!, -v[1]!];
