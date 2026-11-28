/**
 * GLB 三角形索引的规范化。
 *
 * Blender 4.5 导出 glTF 时，部分部件（球体、胶囊、挤出体）的三角形排列顺序每次不同（C 层的遍历顺序，
 * 固定 PYTHONHASHSEED 也没用），但三角形集合与顶点数据完全相同。这里在 GLB 的二进制块里原地改写索引：
 * 每个三角形轮换到"最小顶点打头"（保持绕向），再按字典序给三角形排序。几何不变，其他字节不动，
 * 同一份源文件因此得到逐字节相同的 fighter.glb。
 */

const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const WIDTH: Record<number, 1 | 2 | 4> = { 5121: 1, 5123: 2, 5125: 4 };

export interface IndexRange { offset: number; count: number; width: 1 | 2 | 4 }

interface Accessor { bufferView?: number; byteOffset?: number; componentType: number; count: number }
interface BufferView { buffer: number; byteOffset?: number; byteStride?: number }
interface Gltf { accessors?: (Accessor & { sparse?: unknown })[]; bufferViews?: BufferView[]; meshes?: { primitives: { indices?: number; mode?: number }[] }[] }

/**
 * 从 glTF JSON 算出可以安全规范化的索引区间（相对整个文件的字节偏移）。只处理三角形列表；跳过：
 * 稀疏访问器（改了基础字节，稀疏覆盖就指错位置）、越出 BIN 块的区间、与已处理字节重叠的区间、带步长的视图。
 */
export function indexRangesFromJson(json: Gltf, binStart: number, binLen: number): IndexRange[] {
  const seen = new Set<number>();
  const out: IndexRange[] = [];
  const overlaps = (a: number, b: number) => out.some(r => a < r.offset + r.count * r.width && r.offset < b);
  for (const m of json.meshes ?? []) {
    for (const p of m.primitives) {
      if (p.indices === undefined || (p.mode ?? 4) !== 4 || seen.has(p.indices)) continue; // 共用的索引只处理一次
      seen.add(p.indices);
      const acc = json.accessors?.[p.indices];
      const width = acc && WIDTH[acc.componentType];
      if (!acc || acc.sparse || acc.bufferView === undefined || !width || acc.count % 3 !== 0) continue;
      const bv = json.bufferViews?.[acc.bufferView];
      if (!bv || bv.buffer !== 0 || (bv.byteStride && bv.byteStride !== width)) continue;
      const rel = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
      const end = rel + acc.count * width;
      if (rel < 0 || end > binLen) continue;
      if (overlaps(binStart + rel, binStart + end)) continue;
      out.push({ offset: binStart + rel, count: acc.count, width });
    }
  }
  return out;
}

/** GLB 里所有三角形列表图元的索引在整个文件里的位置（字节偏移、个数、宽度） */
export function glbIndexRanges(glb: Uint8Array): IndexRange[] {
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  if (dv.getUint32(0, true) !== GLB_MAGIC) throw new Error('不是 GLB 文件');
  const jsonLen = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== CHUNK_JSON) throw new Error('GLB 的第一个块不是 JSON');
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLen))) as Gltf;
  const binHeader = 20 + jsonLen;
  if (binHeader + 8 > glb.length || dv.getUint32(binHeader + 4, true) !== CHUNK_BIN) return [];
  const binLen = Math.min(dv.getUint32(binHeader, true), glb.length - binHeader - 8);
  return indexRangesFromJson(json, binHeader + 8, binLen);
}

const cmp = (x: readonly number[], y: readonly number[]) => x[0]! - y[0]! || x[1]! - y[1]! || x[2]! - y[2]!;

/** 返回规范化后的新 GLB（不改输入） */
export function canonicalizeGlbIndices(glb: Uint8Array): Uint8Array {
  const out = glb.slice();
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const get = (r: IndexRange, i: number) => (r.width === 1 ? dv.getUint8(r.offset + i) : r.width === 2 ? dv.getUint16(r.offset + i * 2, true) : dv.getUint32(r.offset + i * 4, true));
  const set = (r: IndexRange, i: number, v: number) => (r.width === 1 ? dv.setUint8(r.offset + i, v) : r.width === 2 ? dv.setUint16(r.offset + i * 2, v, true) : dv.setUint32(r.offset + i * 4, v, true));
  for (const r of glbIndexRanges(out)) {
    const tris: [number, number, number][] = [];
    for (let i = 0; i < r.count; i += 3) {
      const a = get(r, i), b = get(r, i + 1), c = get(r, i + 2);
      // 三种轮换（都保持绕向）里取字典序最小的：退化三角形（某个顶点重复）也只有一个结果
      const rots: [number, number, number][] = [[a, b, c], [b, c, a], [c, a, b]];
      tris.push(rots.reduce((x, y) => (cmp(y, x) < 0 ? y : x)));
    }
    tris.sort(cmp);
    tris.forEach((t, k) => { set(r, k * 3, t[0]); set(r, k * 3 + 1, t[1]); set(r, k * 3 + 2, t[2]); });
  }
  return out;
}
