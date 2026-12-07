import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { buildFighter } from '@arena/bake';
import { containerBuilder, IMAGE } from '../../src/container';

const REPO = resolve(import.meta.dirname, '../../../..');
const SRC = join(REPO, 'fighters', 'paper-crane');

function hasDockerImage(): boolean {
  try {
    execFileSync('docker', ['version'], { stdio: 'ignore', timeout: 5000, windowsHide: true });
    execFileSync('docker', ['image', 'inspect', IMAGE], { stdio: 'ignore', timeout: 5000, windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

function copyPaperCrane(): string {
  const dst = join(mkdtempSync(join(tmpdir(), 'cbuild-')), 'paper-crane');
  cpSync(SRC, dst, { recursive: true, filter: f => relative(SRC, f).split(sep)[0] !== 'out' });
  return dst;
}

describe.skipIf(!hasDockerImage())('containerBuilder（真实 Docker 镜像）', () => {
  it('断网容器构建两次产物逐字节相同；与本机去掉 glbHash 的 frames.json 一致（以容器为准）', async () => {
    const c1 = copyPaperCrane();
    const c2 = copyPaperCrane();
    const h = copyPaperCrane();
    const build = containerBuilder();
    const [r1, r2, rh] = await Promise.all([build(c1), build(c2), buildFighter(h)]);
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(rh.ok).toBe(true);
    for (const f of ['fighter.glb', 'frames.json', 'anim.json']) {
      const b1 = readFileSync(join(r1.outDir, f));
      const b2 = readFileSync(join(r2.outDir, f));
      expect(b1.equals(b2), `容器两次 ${f}`).toBe(true);
    }
    const strip = (p: string) => {
      const j = JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>;
      delete j.glbHash;
      return j;
    };
    expect(strip(join(r1.outDir, 'frames.json'))).toEqual(strip(join(rh.outDir, 'frames.json')));
  }, 600_000);

  it('多个同拓扑球体/胶囊（导出器会合并字节相同的索引访问器）容器构建三次 fighter.glb 逐字节相同', async () => {
    // bmesh 的 spin/uvsphere 面顺序随堆地址变化；不规范化时哪些部件共用索引访问器每次不同（arena_kit/export.py）
    const extra = "\nfor i in range(4):\n    kit.add_part('chest', 'sphere', (0.03, 0.03, 0.03), offset=(0.0, 0.0, 0.03 * i))\n"
      + "    kit.add_part('spine', 'capsule', (0.02, 0.06), offset=(0.0, 0.0, 0.03 * i))\n";
    const dirs = [copyPaperCrane(), copyPaperCrane(), copyPaperCrane()];
    for (const d of dirs) appendFileSync(join(d, 'build.py'), extra);
    const build = containerBuilder();
    const rs = await Promise.all(dirs.map(d => build(d)));
    for (const r of rs) expect(r.ok, JSON.stringify(r.errors)).toBe(true);
    const glbs = rs.map(r => readFileSync(join(r.outDir, 'fighter.glb')));
    expect(glbs[0]!.equals(glbs[1]!), '第 1、2 次').toBe(true);
    expect(glbs[0]!.equals(glbs[2]!), '第 1、3 次').toBe(true);
  }, 600_000);

  it('体型缩放 + 尾巴攻击部位的角色：容器构建两次逐字节相同，且与本机 frames.json（去 glbHash）一致', async () => {
    const BT = join(REPO, 'packages', 'bake', 'test', 'integration', 'bodytail');
    const copy = () => { const d = join(mkdtempSync(join(tmpdir(), 'cbody-')), 'bodytail'); cpSync(BT, d, { recursive: true }); return d; };
    const [c1, c2, h] = [copy(), copy(), copy()];
    const build = containerBuilder();
    const [r1, r2, rh] = await Promise.all([build(c1), build(c2), buildFighter(h)]);
    for (const r of [r1, r2, rh]) expect(r.ok, JSON.stringify(r.errors)).toBe(true);
    for (const f of ['fighter.glb', 'frames.json', 'anim.json']) {
      expect(readFileSync(join(r1.outDir, f)).equals(readFileSync(join(r2.outDir, f))), `容器两次 ${f}`).toBe(true);
    }
    const strip = (p: string) => { const j = JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>; delete j.glbHash; return j; };
    const frames = strip(join(r1.outDir, 'frames.json'));
    expect(frames).toEqual(strip(join(rh.outDir, 'frames.json')));
    expect(frames.body).toEqual({ height: 1100, arm: 1050, leg: 1000, wings: false, tail: true });
  }, 600_000);

  it('蒙皮布衣的容器构建可逐字节复现，并与本机帧表一致', async () => {
    const root = mkdtempSync(join(tmpdir(), 'crobe-'));
    try {
      const mini = join(REPO, 'packages/bake/test/integration/mini');
      const appearance = readFileSync(join(REPO, 'packages/agent-kit/examples/looks/robe.py'), 'utf8');
      const actions = readFileSync(join(mini, 'build.py'), 'utf8');
      const dirs = ['container1', 'container2', 'host'].map(name => {
        const dir = join(root, name);
        mkdirSync(dir);
        copyFileSync(join(mini, 'moves.json'), join(dir, 'moves.json'));
        writeFileSync(join(dir, 'build.py'), appearance + '\n' + actions);
        return dir;
      });
      const [c1, c2, host] = dirs as [string, string, string];
      const build = containerBuilder();
      const [r1, r2, rh] = await Promise.all([build(c1), build(c2), buildFighter(host)]);
      for (const r of [r1, r2, rh]) expect(r.ok, JSON.stringify(r.errors)).toBe(true);
      for (const f of ['fighter.glb', 'frames.json', 'anim.json']) {
        expect(readFileSync(join(r1.outDir, f)).equals(readFileSync(join(r2.outDir, f))), f).toBe(true);
      }
      const strip = (outDir: string) => {
        const j = JSON.parse(readFileSync(join(outDir, 'frames.json'), 'utf8')) as Record<string, unknown>;
        delete j.glbHash;
        return j;
      };
      expect(strip(r1.outDir)).toEqual(strip(rh.outDir));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 600_000);

  it('恶意 build.py 写入只读源码目录失败，宿主机无残留文件', async () => {
    const dir = copyPaperCrane();
    appendFileSync(join(dir, 'build.py'), "\nopen('/work/src/pwned.txt', 'w').write('x')\n");
    const r = await containerBuilder()(dir);
    expect(r.ok).toBe(false);
    expect(existsSync(join(dir, 'pwned.txt'))).toBe(false);
  }, 600_000);

  it('恶意 build.py 访问外网失败，报错含网络异常', async () => {
    const dir = copyPaperCrane();
    appendFileSync(join(dir, 'build.py'), "\nimport urllib.request\nurllib.request.urlopen('http://example.com', timeout=5)\n");
    const r = await containerBuilder()(dir);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r.errors)).toMatch(/URLError|Temporary failure|Name or service|Network is unreachable|errno/i);
  }, 600_000);
});
