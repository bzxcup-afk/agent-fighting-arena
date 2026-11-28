import { describe, it, expect } from 'vitest';
import { canonicalizeGlbIndices, glbIndexRanges, indexRangesFromJson } from '../src/canonical';
import { makeRigGlb } from './fixtures';

/** 读出某段索引（按组件宽度） */
function readIdx(glb: Uint8Array, r: { offset: number; count: number; width: 1 | 2 | 4 }): number[] {
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  return Array.from({ length: r.count }, (_, i) => (r.width === 1 ? dv.getUint8(r.offset + i) : r.width === 2 ? dv.getUint16(r.offset + i * 2, true) : dv.getUint32(r.offset + i * 4, true)));
}
function writeIdx(glb: Uint8Array, r: { offset: number; width: 1 | 2 | 4 }, v: number[]): void {
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  v.forEach((x, i) => (r.width === 1 ? dv.setUint8(r.offset + i, x) : r.width === 2 ? dv.setUint16(r.offset + i * 2, x, true) : dv.setUint32(r.offset + i * 4, x, true)));
}
/** 打乱三角形顺序，并把每个三角形的起点轮换一下（绕向不变）——模拟 Blender 导出的不确定顺序 */
function scramble(glb: Uint8Array): Uint8Array {
  const out = glb.slice();
  for (const r of glbIndexRanges(out)) {
    const ix = readIdx(out, r);
    const tris: number[][] = [];
    for (let i = 0; i < ix.length; i += 3) tris.push(ix.slice(i, i + 3));
    tris.reverse();
    const rot = tris.map((t, k) => (k % 2 ? [t[1]!, t[2]!, t[0]!] : t));
    writeIdx(out, r, rot.flat());
  }
  return out;
}
/** 三角形集合（按"最小顶点打头"轮换，保留绕向） */
const triSet = (glb: Uint8Array) => glbIndexRanges(glb).map(r => {
  const ix = readIdx(glb, r);
  const ts: string[] = [];
  for (let i = 0; i < ix.length; i += 3) { const t = ix.slice(i, i + 3); const m = t.indexOf(Math.min(...t)); ts.push([...t.slice(m), ...t.slice(0, m)].join(',')); }
  return ts.sort().join('|');
});

describe('GLB 索引规范化', () => {
  const meshes = [{ parent: 'head', size: [0.2, 0.2, 0.2] as [number, number, number], alpha: 1, tris: 24 }, { parent: 'chest', size: [0.3, 0.2, 0.3] as [number, number, number], alpha: 1, tris: 24 }];

  it('同一组三角形、不同顺序：规范化后逐字节相同', async () => {
    const glb = await makeRigGlb({ meshes });
    const a = canonicalizeGlbIndices(glb);
    const b = canonicalizeGlbIndices(scramble(glb));
    expect(glbIndexRanges(glb).length).toBeGreaterThan(0);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });
  it('三角形集合与绕向不变，非索引字节不变，结果幂等', async () => {
    const glb = await makeRigGlb({ meshes });
    const c = canonicalizeGlbIndices(glb);
    expect(triSet(c)).toEqual(triSet(glb));
    expect(c.length).toBe(glb.length);
    const ranges = glbIndexRanges(glb);
    for (let i = 0; i < glb.length; i++) {
      const inIdx = ranges.some(r => i >= r.offset && i < r.offset + r.count * r.width);
      if (!inIdx && glb[i] !== c[i]) throw new Error(`非索引字节被改动：${i}`);
    }
    expect(Buffer.from(canonicalizeGlbIndices(c)).equals(Buffer.from(c))).toBe(true);
  });
  it('终审 1：退化三角形（最小顶点出现两次）也收敛到同一个轮换', async () => {
    const glb = await makeRigGlb({ meshes });
    const r = glbIndexRanges(glb)[0]!;
    const a = glb.slice(); writeIdx(a, r, [1, 2, 1, ...readIdx(a, r).slice(3)]);
    const b = glb.slice(); writeIdx(b, r, [2, 1, 1, ...readIdx(b, r).slice(3)]);
    expect(Buffer.from(canonicalizeGlbIndices(a)).equals(Buffer.from(canonicalizeGlbIndices(b)))).toBe(true);
  });
  it('终审 2：稀疏索引、越出 BIN 块、与已处理字节重叠的访问器都跳过不改', () => {
    const json = {
      accessors: [
        { bufferView: 0, componentType: 5123, count: 3 },
        { bufferView: 0, componentType: 5123, count: 3, sparse: { count: 1 } },
        { bufferView: 1, componentType: 5123, count: 3 },
        { bufferView: 0, byteOffset: 0, componentType: 5123, count: 3 },
      ],
      bufferViews: [{ buffer: 0, byteOffset: 0 }, { buffer: 0, byteOffset: 1000 }],
      meshes: [{ primitives: [{ indices: 0 }, { indices: 1 }, { indices: 2 }, { indices: 3 }] }],
    };
    expect(indexRangesFromJson(json, 100, 64)).toEqual([{ offset: 100, count: 3, width: 2 }]);
  });
  it('不改输入', async () => {
    const glb = await makeRigGlb({ meshes });
    const before = Buffer.from(scramble(glb));
    const input = Uint8Array.from(before);
    canonicalizeGlbIndices(input);
    expect(Buffer.from(input).equals(before)).toBe(true);
  });
});
