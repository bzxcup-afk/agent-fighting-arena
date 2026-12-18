import { Mesh, ShaderMaterial, VertexBuffer, type Scene } from '@babylonjs/core';
import type { ShapeOffsets } from './debug';
import type { Impact } from './impact';
import type { Side } from '@arena/sim';

// 所有接触造型共用一个动态网格。顶点按事件种子和年龄重建，暂停时不依赖粒子系统的时钟。
const MAX = 1536;
const TAU = Math.PI * 2;
export class ImpactView {
  private readonly mesh: Mesh;
  private readonly positions = new Float32Array(MAX * 9);
  private readonly colors = new Float32Array(MAX * 12);
  private count = 0;

  constructor(scene: Scene, private readonly low: boolean, private readonly reduced: boolean,
    private readonly chest: (side: Side) => { x: number; y: number } | null) {
    const mesh = this.mesh = new Mesh('contact-strokes', scene);
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.setVerticesData(VertexBuffer.PositionKind, this.positions, true);
    mesh.setVerticesData(VertexBuffer.ColorKind, this.colors, true);
    mesh.setIndices(Array.from({ length: MAX * 3 }, (_, i) => i));
    const mat = new ShaderMaterial('impact-ink', scene, {
      vertexSource: 'attribute vec3 position; attribute vec4 color; uniform mat4 worldViewProjection; varying vec4 ink; void main(){ ink=color; gl_Position=worldViewProjection*vec4(position,1.0); }',
      fragmentSource: 'precision highp float; varying vec4 ink; void main(){ gl_FragColor=ink; }',
    }, { attributes: ['position', 'color'], uniforms: ['worldViewProjection'], needAlphaBlending: true });
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mesh.material = mat;
    mesh.alphaIndex = 10;
    mesh.subMeshes[0]!.setBoundingInfo(mesh.getBoundingInfo());
    mesh.setEnabled(false);
  }

  private tri(x: number, y: number, u: number, v: number, a: number, b: number, color: number, alpha: number) {
    if (this.count >= MAX) return;
    const i = this.count++;
    this.positions.set([x,y,.39, u,v,.39, a,b,.39], i * 9);
    for (let j = i * 12; j < i * 12 + 12; j += 4) {
      this.colors[j] = (color >> 16) / 255;
      this.colors[j+1] = ((color >> 8) & 255) / 255;
      this.colors[j+2] = (color & 255) / 255;
      this.colors[j+3] = alpha;
    }
  }

  update(events: Impact[], frame: number, off: ShapeOffsets, debug = false) {
    this.count = 0;
    for (const e of events) {
      const age = frame - e.frame;
      const grab = e.kind === 'command_grab';
      const guard = e.kind === 'block', slam = e.kind === 'slam', release = e.kind === 'release';
      const counter = e.kind === 'counter', heavy = e.kind === 'heavy', big = e.kind === 'super';
      const life = big ? 13 : grab || slam || e.kind === 'ko' ? 12 : counter ? 11 : heavy ? 10 : 6;
      if (age < 0 || age >= life) continue;
      const dx = age ? 0 : off[e.owner][0], dy = age ? 0 : off[e.owner][1];
      // 校正朝相机方向的绘制偏移，避免边角接触点因透视向外漂移。
      const cam = this.mesh.getScene().activeCamera!.position;
      const k = .39 / cam.z;
      // 指令投成立时被投方已经被举起，模拟坐标仍在地面。
      const anchor = grab ? this.chest(e.owner) : null;
      const x = (anchor?.x ?? (e.x + dx) / 1000) * (1-k) + cam.x*k;
      const y = (anchor?.y ?? (e.y + dy) / 1000) * (1-k) + cam.y*k;
      const t = age / life, opacity = 1 - t*t;
      const tint = guard ? 0x9ceaff : slam ? 0xedcfaa : big || release ? 0xffad55 : counter ? 0xff6244 : 0xffcc65;
      let seed = (e.frame * 397 + e.index * 7919 + 1337) >>> 0;
      const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
      const stroke = (angle: number, start: number, len: number, width: number, col: number, alpha: number) => {
        const c = Math.cos(angle), s = Math.sin(angle), u = x+e.dir*c*start, v = y+s*start;
        this.tri(u-e.dir*s*width,v+c*width, u+e.dir*s*width,v-c*width, u+e.dir*c*len,v+s*len,col,alpha);
      };
      const arc = (r: number, half: number, width: number, col: number, dir = e.dir) => {
        const n = this.low ? 12 : 30;
        for (let j=0; j<n; j++) {
          const a = half*(2*j/n-1), b = half*(2*(j+1)/n-1);
          const ca = -dir*Math.cos(a), sa = Math.sin(a), cb = -dir*Math.cos(b), sb = Math.sin(b);
          const u = x+r*ca, v = y+r*sa, q = x+r*cb, z = y+r*sb;
          this.tri(u,v,q,z,u+width*ca,v+width*sa,col,opacity);
          this.tri(q,z,q+width*cb,z+width*sb,u+width*ca,v+width*sa,col,opacity);
        }
      };
      if (debug && e.index >= 0 && e.kind !== 'ko') {
        const color = e.source === 'circle' ? 0x00ffb7 : e.source === 'trajectory' ? 0x55cfff : 0xff639e;
        arc(.075,Math.PI,.014,color);
        for (let j=0;j<4;j++) stroke(j*TAU/4,.065,.10,.009,color,1);
      }
      if (grab) {
        // 两侧向内扣合，留空中心。减少动态效果时直接显示闭合造型。
        const r = .24 + (this.reduced ? 0 : .19 * Math.max(0, 1-age/5)**2);
        for (const dir of [-1, 1]) {
          arc(r-.014, 1.15, .073, 0x491627, dir);
          arc(r, 1.1, .045, 0xff8b16, dir);
          arc(r, 1.02, .018, 0xfff4bf, dir);
          const angle = dir === 1 ? 0 : Math.PI;
          stroke(angle, r+.04, -.15, .10, 0x491627, opacity);
          stroke(angle, r+.03, -.115, .074, 0xffed99, opacity);
        }
        continue;
      }
      if (e.kind === 'ko') { arc(.16 + t*.62,Math.PI,.013,0xffedb0); continue; }
      if (guard) arc((e.super ? .35 : .24)*(1-.56*t),1.17,e.super ? .046 : .025,0xb8f6ff);
      else if (release) {
        for (let i=-1;i<=1;i++) stroke(i*.22,.12+t*.48,.64*(1-t),.035,tint,opacity);
        continue;
      } else if (!slam && age < (counter ? 4 : heavy || big ? 3 : 2)) {
        const r = (counter ? .48 : big ? .36 : heavy ? .24 : .12)*(1-t);
        for (let j=0;j<6;j++) stroke(j*TAU/6+(counter ? .79 : .12),-.015,r*(j%3 ? .44 : 1),r*.17,0xfffbe2,opacity);
        if (e.whiff) stroke(2.36,0,.36,.022,0xff8752,opacity);
      }
      if (e.coreOnly) continue;
      if (!this.low && ((heavy && age>=2) || (big && age>=1))) arc(.09+.42*t,big ? Math.PI : 1.55,.027*(1-t),tint);
      if (((heavy || big || counter) && !age) || (heavy && age > 8)) continue;
      const count = Math.ceil((guard ? 6 : big ? 28 : heavy ? 18 : counter ? 16 : 8) * (e.muted ? .5 : 1) * (this.low ? .5 : 1));
      for (let j=0; j<count; j++) {
        const angle = slam ? (j%2 ? Math.PI : 0) + (j%2 ? -1 : 1)*rand()*.32 :
          guard ? (j%2 ? 1 : -1)*(1.55+rand()*.5) :
          (e.upward ? 1.2 : 0) + (counter ? (j%2 ? .75 : -.42)+(rand()-.5)*.44 : (rand()-.5)*(big ? TAU : 2.6));
        const d = (.05+t*(slam ? .72 : big ? .85 : .51))*(.52+rand());
        stroke(angle,d,(.055+rand()*.19)*(1-t), (slam ? .043 : .014)*(1-t),j%3 ? tint : 0xfff6de,opacity);
      }
    }
    this.mesh.setEnabled(this.count > 0);
    if (!this.count) return;
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.positions);
    this.mesh.updateVerticesData(VertexBuffer.ColorKind, this.colors);
    this.mesh.subMeshes[0]!.indexCount = this.count * 3;
  }
  clear() { this.mesh.setEnabled(false); }
}
