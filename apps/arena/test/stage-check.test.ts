import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Document, NodeIO, Primitive } from '@gltf-transform/core';
import { checkStage, STAGE_LAYERS, STAGE_LIMITS } from '../scripts/stage-check';

const STAGES = resolve(import.meta.dirname, '../../../stages');

async function synth(o: {
  layers?: string[]; floorY?: number; floorHalf?: number; camera?: boolean; nan?: boolean; strip?: boolean; resources?: boolean;
} = {}): Promise<Uint8Array> {
  const doc = new Document();
  const buf = doc.createBuffer();
  const scene = doc.createScene('stage');
  doc.getRoot().setDefaultScene(scene);
  const material = o.resources ? doc.createMaterial('paint').setBaseColorTexture(doc.createTexture('tile')
    .setMimeType('image/png')
    .setImage(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVZ0AAAAASUVORK5CYII=', 'base64'))) : null;
  for (const name of o.layers ?? STAGE_LAYERS) {
    const half = name === 'floor' ? (o.floorHalf ?? 12) : 1;
    const y = name === 'floor' ? (o.floorY ?? 0) : 1;
    const positions = [-half, y, -1, half, y, -1, half, y, 1];
    if (o.strip) positions.push(-half, y, 1);
    if (o.nan && name === 'mid') positions[0] = Number.NaN;
    const prim = doc.createPrimitive().setAttribute('POSITION',
      doc.createAccessor().setType('VEC3').setArray(new Float32Array(positions)).setBuffer(buf));
    if (o.strip) prim.setMode(Primitive.Mode.TRIANGLE_STRIP);
    if (material) prim.setMaterial(material);
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
  }
  if (o.camera) scene.addChild(doc.createNode('camera').setCamera(doc.createCamera('camera')));
  return new NodeIO().writeBinary(doc);
}

function rewriteJson(glb: Uint8Array, update: (json: Record<string, unknown>) => void): Uint8Array {
  const end = new DataView(glb.buffer, glb.byteOffset, glb.byteLength).getUint32(12, true) + 20;
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, end))) as Record<string, unknown>;
  update(json);
  const bytes = new TextEncoder().encode(JSON.stringify(json));
  const padded = (bytes.length + 3) & ~3;
  const out = new Uint8Array(20 + padded + glb.length - end);
  out.set(glb.subarray(0, 20));
  const view = new DataView(out.buffer);
  view.setUint32(8, out.length, true);
  view.setUint32(12, padded, true);
  out.fill(0x20, 20, 20 + padded);
  out.set(bytes, 20);
  out.set(glb.subarray(end), 20 + padded);
  return out;
}

describe('checkStage', () => {
  it('合规的四层场景通过', async () => {
    expect(await checkStage(await synth(), { stageHalf: 5 })).toEqual([]);
  });

  it('报告缺少、多出和重复的根节点', async () => {
    expect((await checkStage(await synth({ layers: ['floor', 'mid', 'far'] }))).join()).toContain('foreground');
    expect((await checkStage(await synth({ layers: [...STAGE_LAYERS, 'extra'] }))).join()).toContain('extra');
    expect((await checkStage(await synth({ layers: [...STAGE_LAYERS, 'floor'] }))).join()).toContain('重复');
  });

  it('宿主独占灯光和相机', async () => {
    expect((await checkStage(await synth({ camera: true }))).join()).toContain('相机');
    const glb = rewriteJson(await synth(), json => { json.extensionsUsed = ['KHR_lights_punctual']; });
    expect((await checkStage(glb)).join()).toContain('灯光');
  });

  it('自包含资源拒绝外部引用和 data URI', async () => {
    const glb = await synth();
    for (const uri of ['other.bin', 'https://example.invalid/image.png', 'data:image/png;base64,']) {
      const data = rewriteJson(glb, json => { json.images = [{ uri }]; });
      expect((await checkStage(data)).join()).toContain('uri');
    }
    const data = rewriteJson(glb, json => { (json.buffers as Record<string, unknown>[])[0]!.uri = 'other.bin'; });
    expect((await checkStage(data)).join()).toContain('uri');
  });

  it('截断和伪造 GLB 头返回诊断', async () => {
    const glb = await synth();
    expect((await checkStage(glb.subarray(0, 16))).join()).toContain('无法读取');
    const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
    view.setUint32(12, glb.length + 4, true);
    expect((await checkStage(glb)).join()).toContain('无法读取');
  });

  it('地面抬高或覆盖范围不够', async () => {
    expect((await checkStage(await synth({ floorY: 0.3 }), { stageHalf: 5 })).join()).toContain('地面');
    expect((await checkStage(await synth({ floorHalf: 4 }), { stageHalf: 5 })).join()).toContain('地面');
  });

  it('拒绝非有限的顶点坐标', async () => {
    expect((await checkStage(await synth({ nan: true }))).join()).toContain('有限');
  });

  it('拒绝 POSITION 声明中的非有限边界', async () => {
    const glb = rewriteJson(await synth(), json => {
      (json.accessors as Record<string, unknown>[])[2]!.min = [null, 1, -1];
    });
    expect((await checkStage(glb)).join()).toContain('POSITION');
  });

  it('检查字节和三角面上限，并正确统计三角带', async () => {
    expect((await checkStage(await synth({ strip: true }), { limits: { ...STAGE_LIMITS, triangles: 7 } })).join()).toContain('三角面 8');
    expect((await checkStage(await synth(), { limits: { ...STAGE_LIMITS, bytes: 1 } })).join()).toContain('文件');
  });

  it('一次列出所有问题：超大小、带灯光、缺层同时报告', async () => {
    const glb = rewriteJson(await synth({ layers: ['floor', 'foreground', 'mid'] }), json => {
      json.extensionsUsed = ['KHR_lights_punctual'];
    });
    const issues = (await checkStage(glb, { limits: { ...STAGE_LIMITS, bytes: 1 } })).join(' | ');
    expect(issues).toContain('文件');
    expect(issues).toContain('灯光');
    expect(issues).toContain('缺少根节点 far');
  });

  it('分别检查材质数量、贴图张数与最大尺寸', async () => {
    const limits = { ...STAGE_LIMITS, materials: 0, textures: 0, textureSize: 0 };
    const issues = await checkStage(await synth({ resources: true }), { limits });
    expect(issues).toEqual(expect.arrayContaining([
      expect.stringContaining('材质 1'),
      expect.stringContaining('贴图 1 张'),
      expect.stringContaining('尺寸 1×1'),
    ]));
  });

  it('仓库中每个场景都通过相同门槛', async () => {
    const ids = readdirSync(STAGES).filter(id => existsSync(join(STAGES, id, 'stage.glb')));
    expect(ids).toContain('meridian-court');
    expect(ids).toContain('lantern-quay');
    for (const id of ids) expect(await checkStage(readFileSync(join(STAGES, id, 'stage.glb'))), id).toEqual([]);
  });
});
