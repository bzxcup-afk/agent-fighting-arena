import { Color3, MeshBuilder, ShaderMaterial, type Mesh, type TransformNode } from '@babylonjs/core';
import type { FxSigil } from '@arena/spec';

// 纹章位于角色身后。视图空间退后少许，换边时不会盖住脸或身前的手脚。
const vertexSource = `
  attribute vec3 position;
  uniform mat4 worldView, projection;
  varying vec2 point;
  void main() {
    point = position.xy;
    vec4 p = worldView * vec4(position, 1.);
    p.z -= .29;
    gl_Position = projection * p;
  }
`;

// 将极坐标折成六个扇区，复用晶面、分枝和刻度。各层合成到同一个透明面上。
const fragmentSource = `
  precision highp float;
  varying vec2 point;
  uniform vec3 ice, accent;
  uniform float kind, age, charge, releasePhase;
  const float TAU=6.28318530718;
  float line(float d, float w) { return 1.-smoothstep(w,w+.007,abs(d)); }
  float arc(float a) { return mod(a+3.141593,TAU)-3.141593; }
  float wedge(float a,float n) { return arc(a*n)/n; }
  float flare(vec2 p) {
    vec2 d=abs(p);
    return max(0.,1.-(d.x+d.y+58.*d.x*d.y)*6.);
  }
  void main() {
    vec2 p=point;
    float t=releasePhase, power=charge*(1.-smoothstep(.26,1.,t));
    float spin=age*.019;
    float ring=0., gold=0., core=0., haze=0., facets=0.;
    if (kind<1.5) {
      // 霜冠和出射印记。内外圈反向旋转，释放后晶瓣脱落。
      float scale=.52+.45*charge+.18*t;
      if (kind>.5) p.x*=1.42;
      float r=length(p)/scale, a=atan(p.y,p.x+.000001);
      float b=wedge(a-spin,6.);
      vec2 h=r*vec2(cos(b),abs(sin(b)));
      float c=wedge(a+spin*.62,12.);
      float gap=smoothstep(.022,.052,abs(c));
      ring=(line(r-.86,.006)+.73*line(r-.90,.002))*gap;
      gold=line(r-.73,.004)+line(r-.957,.003)*smoothstep(.08,.17,abs(b));
      gold+=line(wedge(a+spin*.62,72.),.002)*line(r-.824,.013)*gap;
      float branch=line(h.y,.004)+line(h.x-h.y-.44,.005)+line(h.x-h.y-.59,.004);
      ring+=branch*smoothstep(.21,.41,h.x)*(1.-smoothstep(.76,.91,h.x))*(1.-smoothstep(.10,.18,h.y));
      ring+=line(h.x-.60,.003)*.72+line(h.x-.64,.002)*.42;
      float diamond=abs(h.x-.97-.22*t)/.235+h.y/.057;
      facets=(1.-smoothstep(.95,1.,diamond))*(.34+.49*step(0.,b));
      core=line(diamond-1.,.018)+flare(vec2(h.x-.91,h.y))*.95;
      gold+=line(abs(h.x-.70)+h.y*1.3-.10,.005);
      vec2 gem=vec2(r*cos(c)-.883,r*sin(c));
      core+=.8*flare(gem*1.5);
      gold+=line(abs(gem.x)+abs(gem.y)-.046,.004);
      haze=.32*exp(-20.*abs(r-.85))+.20*exp(-12.*abs(h.x-.61));
      haze+=.47*exp(-14.*length(gem))+.42*exp(-25.*h.y)*smoothstep(.46,.88,h.x);
      if(kind>.5) core+=.8*flare(p*.46);
    } else {
      // 挑踢向上划弧，尾扫在腰间斜掠。让线宽沿弧长收尖。
      if(kind>2.5) p.y=(p.y-.13*p.x)*3.15;
      float r=length(p), a=atan(p.y,p.x+.000001);
      float mid=kind>2.5 ? -1.48+age*.14 : -.28+age*.115;
      float d=arc(a-mid);
      float alpha=1.-smoothstep(.05,1.84,abs(d));
      float edge=.81+.11*charge+.16*t+.038*d;
      float width=.082*alpha;
      ring=alpha*line(r-edge,width*.39);
      core=alpha*line(r-edge-.025,width*.14);
      gold=alpha*line(r-edge-.073-.024*sin(4.*a+spin),.005);
      facets=.65*alpha*line(r-edge+.12+.052*cos(3.*a+spin),.008);
      haze=.65*exp(-14.*abs(r-edge))*alpha;
      core+=flare(vec2(r-edge,d-.41)*.69);
    }
    // 主环之外是错时抛出的碎冰和星芒，角度只依赖动画帧。
    float polar=atan(p.y,p.x+.000001)+.37*spin;
    float id=floor(polar*24./TAU+.5);
    float seed=fract(sin(id*31.73)*153.5);
    float rad=.68+.36*seed+t*(.22+.32*seed);
    vec2 shard=vec2(length(p)-rad,wedge(polar,24.)*rad);
    float glint=flare(shard*(1.6+seed));
    float cut=abs(shard.x)*11.+abs(shard.y)*44.;
    float mask=kind<1.5 ? 1. : smoothstep(-.45,.45,p.x);
    core+=glint*mask;
    facets+=mask*(1.-smoothstep(.84,1.,cut))*(.4+.5*step(0.,shard.y));
    float fade=(1.-smoothstep(1.35,1.60,length(p)))*power;
    float weight=ring+facets+gold+core+haze;
    vec3 pigment=(ice*(ring+haze+facets)+accent*gold+vec3(1.)*core)/max(.001,weight);
    gl_FragColor=vec4(mix(pigment,vec3(1.),min(.86,core*.63)),fade*min(1.,weight));
  }
`;

const KIND = { corona: 0, seal: 1, crescent: 2, sweep: 3 };

export class SigilView {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;

  constructor(private readonly parent: TransformNode) {
    const scene = parent.getScene();
    this.mesh = MeshBuilder.CreatePlane(parent.name + '_sigil', { size: 3.2 }, scene);
    this.hide();
    this.mesh.isPickable = false;
    const mat = this.material = new ShaderMaterial(parent.name + '_sigilInk', scene, {
      vertexSource, fragmentSource,
    }, {
      attributes: ['position'], needAlphaBlending: true,
      uniforms: ['worldView', 'projection', 'ice', 'accent', 'kind', 'age', 'charge', 'releasePhase'],
    });
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    this.mesh.material = mat;
    // 提前编译，首次出招才挂上模型，避开角色投影和描边收集。
    mat.isReady(this.mesh);
  }

  show(spec: FxSigil, frame: number, group: string): void {
    const { pattern, peak } = spec;
    const age = frame - peak;
    const lead = Math.min(peak - 1, pattern === 'corona' ? 24 : pattern === 'seal' ? 17 : 9);
    const guard = group === 'block_stand' || group === 'block_crouch';
    const duration = guard ? 9 : pattern === 'corona' ? 28 : 16;
    if (age <= -lead || age >= duration) return this.hide();
    const r = spec.radius / 1000;
    this.mesh.parent = this.parent;
    this.mesh.setEnabled(true);
    this.mesh.scaling.setAll(r);
    if (guard) {
      const low = group === 'block_crouch';
      this.mesh.position.set((low ? .72 : .52) + Math.min(.08, Math.abs(age)*.02), low ? .95 : 1.30, 0);
      this.mesh.scaling.x *= .68;
    } else {
      this.mesh.position.set(pattern === 'seal' ? .89 : 0, pattern === 'sweep' ? .78 : 1, 0);
    }
    this.material.setColor3('ice', Color3.FromHexString(spec.color));
    this.material.setColor3('accent', Color3.FromHexString(spec.accent));
    this.material.setFloat('kind', KIND[pattern]);
    this.material.setFloat('age', age);
    this.material.setFloat('charge', Math.min(1, 1 + age / (guard ? 5 : lead)));
    this.material.setFloat('releasePhase', Math.max(0, age / duration));
  }
  hide(): void { this.mesh.setEnabled(false); }
  dispose(): void { this.mesh.dispose(false, true); }
}
