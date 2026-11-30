import raw from '@arena/blender-kit/skeleton.json';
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
export const SKELETON = raw as { id: string; bones: BoneSpec[] };

/** Blender（Z 向上，左手 +Y）→ glTF（Y 向上） */
export const toGltf = (v: readonly number[]): V3 => [v[0]!, v[2]!, -v[1]!];
