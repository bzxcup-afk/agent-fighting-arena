import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import type { CgFighterCard } from '../src/cg-arcade';

const APP_ROOT = resolve(import.meta.dirname, '..');
const S2_V15 = join(APP_ROOT, 'public/campaigns/s2-champion/v15');
const S2_BLIND = join(APP_ROOT, 'public/campaigns/s2-champion/blind');
const BGM_SRC = join(APP_ROOT, 'public/bgm');
const CG_PUBLIC = join(APP_ROOT, '.cg-public');
const CG_DIST = join(APP_ROOT, 'dist-crazygames');
const CG_ZIP = join(APP_ROOT, 'dist-crazygames.zip');

interface CuratedFighter {
  sourceId: string;
  slug: string;
  nameEn: string;
  nameZh: string;
  model: string;
  taglineEn: string;
  taglineZh: string;
  bossTier?: boolean;
}

/** 精选 8 位 S2 明星角色（高颜值、风格多样、含头部 Boss AI） */
const CURATED: CuratedFighter[] = [
  {
    sourceId: 'claude-opus-5-5-xhigh-claude-champion-a1',
    slug: 'iron-tide',
    nameEn: 'Iron Tide',
    nameZh: '铁潮',
    model: 'Claude Opus 5.5',
    taglineEn: 'Balanced martial artist with frame-tight combos',
    taglineZh: '全能格斗大师 · 精准算帧连段',
    bossTier: true,
  },
  {
    sourceId: 'gpt-6.2-astra-xhigh-codex-champion-a1',
    slug: 'sunken-bell',
    nameEn: 'Sunken Bell',
    nameZh: '沉钟 · 砚九',
    model: 'GPT-6.2 Astra',
    taglineEn: 'Armored juggernaut with multi-hit shockwaves',
    taglineZh: '重甲宗师 · 巨型多段冲击波',
    bossTier: true,
  },
  {
    sourceId: 'gemini-4-neon-antigravity-champion-a1',
    slug: 'storm-vajra',
    nameEn: 'Storm Vajra',
    nameZh: '苍雷 · 破军',
    model: 'Gemini 4 Neon',
    taglineEn: 'Lightning striker with anti-air dominance',
    taglineZh: '雷霆破军 · 强势对空与连压',
  },
  {
    sourceId: 'gpt-6.2-sol-xhigh-codex-champion-a1',
    slug: 'tide-warden',
    nameEn: 'Tide Warden',
    nameZh: '玄汐 · 潮闸守卫',
    model: 'GPT-6.2 Sol',
    taglineEn: 'Heavy sea-plate sentinel with crisp strikes',
    taglineZh: '重装海甲 · 扎实立回与重击',
  },
  {
    sourceId: 'claude-sonnet-5-5-xhigh-claude-champion-a1',
    slug: 'raiga',
    nameEn: 'Raiga',
    nameZh: '雷牙',
    model: 'Claude Sonnet 5.5',
    taglineEn: 'Relentless rushdown brawler',
    taglineZh: '近身快攻 · 迅猛压制流',
  },
  {
    sourceId: 'gemini-4-hydrogen-antigravity-champion-a1',
    slug: 'volt-striker',
    nameEn: 'Volt-Striker',
    nameZh: '震岳',
    model: 'Gemini 4 Hydrogen',
    taglineEn: 'High-voltage armored specialist',
    taglineZh: '高压电铠 · 爆发力十足',
  },
  {
    sourceId: 'kimi-k3.1-pro-max-opencode-champion-a1',
    slug: 'ion-vanguard',
    nameEn: 'Ion Vanguard',
    nameZh: '霆枢',
    model: 'Kimi K3.1 Pro',
    taglineEn: 'Disciplined mid-range duelist',
    taglineZh: '中距控场 · 攻守均衡',
  },
  {
    sourceId: 'minimax-m4-max-opencode-champion-a1',
    slug: 'azure-heron',
    nameEn: 'Azure Heron',
    nameZh: '苍鹭',
    model: 'MiniMax M4',
    taglineEn: 'S2 Battle #1 · Ruthless hit-confirm AI',
    taglineZh: 'S2 战斗榜首 · 零延迟确认 AI',
    bossTier: true,
  },
];

function sha256File(p: string): string {
  return createHash('sha256').update(readFileSync(p)).digest('hex');
}

function buildBlindShotMap(): Map<string, string> {
  const map = new Map<string, string>();
  const indexPath = join(S2_BLIND, 'index.json');
  if (!existsSync(indexPath)) return map;
  const list = JSON.parse(readFileSync(indexPath, 'utf8')) as { id: string }[];
  for (const item of list) {
    const glb = join(S2_BLIND, item.id, 'fighter.glb');
    const shot = join(S2_BLIND, item.id, 'shot.png');
    if (existsSync(glb) && existsSync(shot)) {
      map.set(sha256File(glb), shot);
    }
  }
  return map;
}

function dirStats(dir: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      const sub = dirStats(p);
      files += sub.files;
      bytes += sub.bytes;
    } else {
      files += 1;
      bytes += statSync(p).size;
    }
  }
  return { files, bytes };
}

function stageAssets(): CgFighterCard[] {
  rmSync(CG_PUBLIC, { recursive: true, force: true });
  mkdirSync(join(CG_PUBLIC, 'fighters'), { recursive: true });
  mkdirSync(join(CG_PUBLIC, 'portraits'), { recursive: true });
  cpSync(BGM_SRC, join(CG_PUBLIC, 'bgm'), { recursive: true });

  const shotMap = buildBlindShotMap();
  const cards: CgFighterCard[] = [];

  for (const c of CURATED) {
    const srcDir = join(S2_V15, 'fighters', c.sourceId);
    if (!existsSync(srcDir)) throw new Error(`找不到源角色目录：${srcDir}`);
    const dstDir = join(CG_PUBLIC, 'fighters', c.slug);
    mkdirSync(dstDir, { recursive: true });

    const required = ['fighter.glb', 'moves.json', 'frames.json'];
    const optional = ['fx.json', 'manifest.json', 'brain.js'];
    for (const f of required) {
      const p = join(srcDir, f);
      if (!existsSync(p)) throw new Error(`角色 ${c.slug} 缺少必需文件：${p}`);
      cpSync(p, join(dstDir, f));
    }
    const extraFiles: string[] = [];
    for (const f of optional) {
      const p = join(srcDir, f);
      if (existsSync(p)) {
        cpSync(p, join(dstDir, f));
        extraFiles.push(f);
      }
    }

    const glbHash = sha256File(join(srcDir, 'fighter.glb'));
    const shotPath = shotMap.get(glbHash);
    if (!shotPath) throw new Error(`找不到角色 ${c.slug} 对应的立绘 shot.png`);
    cpSync(shotPath, join(CG_PUBLIC, 'portraits', `${c.slug}.png`));

    cards.push({
      id: c.slug,
      nameEn: c.nameEn,
      nameZh: c.nameZh,
      model: c.model,
      taglineEn: c.taglineEn,
      taglineZh: c.taglineZh,
      portrait: `./portraits/${c.slug}.png`,
      base: `./fighters/${c.slug}/`,
      files: extraFiles,
      bossTier: c.bossTier,
    });
  }

  writeFileSync(join(CG_PUBLIC, 'fighters', 'roster.json'), JSON.stringify(cards, null, 2) + '\n');
  return cards;
}

function runViteBuild(): void {
  const isWin = process.platform === 'win32';
  const r = spawnSync(isWin ? 'pnpm.cmd' : 'pnpm', ['exec', 'vite', 'build'], {
    cwd: APP_ROOT,
    env: { ...process.env, VITE_TARGET: 'crazygames' },
    stdio: 'inherit',
    shell: isWin,
  });
  if (r.status !== 0) throw new Error(`Vite CrazyGames 构建失败，退出码 ${r.status}`);
}

function verifyBundle(): void {
  const indexHtml = join(CG_DIST, 'index.html');
  if (!existsSync(indexHtml)) throw new Error('构建产物缺少根目录 index.html');
  const html = readFileSync(indexHtml, 'utf8');
  if (/(src|href)=["']\/(?!\/)/.test(html)) {
    throw new Error('index.html 包含绝对根路径引用，不符合 CrazyGames 相对路径要求');
  }
  const st = dirStats(CG_DIST);
  const mb = st.bytes / 1024 / 1024;
  console.log(`\n=== CrazyGames 试投包体检 ===`);
  console.log(`输出目录：${CG_DIST}`);
  console.log(`文件总数：${st.files}（CrazyGames 上限 1500）`);
  console.log(`总计体积：${mb.toFixed(2)} MB（CrazyGames 上限 250 MB）`);
  if (st.files > 1500) throw new Error(`文件数超过 CrazyGames 1500 上限：${st.files}`);
  if (mb > 250) throw new Error(`包体超过 CrazyGames 250 MB 上限：${mb.toFixed(2)} MB`);
}

function makeZip(): void {
  rmSync(CG_ZIP, { force: true });
  if (process.platform === 'win32') {
    const r = spawnSync('powershell', [
      '-NoProfile', '-Command',
      `Compress-Archive -Path '${CG_DIST}\\*' -DestinationPath '${CG_ZIP}' -Force`,
    ], { stdio: 'inherit' });
    if (r.status !== 0) throw new Error(`压缩 zip 失败，退出码 ${r.status}`);
  } else {
    const r = spawnSync('zip', ['-r', CG_ZIP, '.'], { cwd: CG_DIST, stdio: 'inherit' });
    if (r.status !== 0) throw new Error(`压缩 zip 失败，退出码 ${r.status}`);
  }
  const zipMb = (statSync(CG_ZIP).size / 1024 / 1024).toFixed(2);
  console.log(`✓ 已生成可上传压缩包：${CG_ZIP}（${zipMb} MB）`);
}

function main() {
  const skipBuild = process.argv.includes('--stage-only');
  console.log('1/3 整理 CrazyGames 精选 8 角色与立绘...');
  const cards = stageAssets();
  console.log(`已准备 ${cards.length} 名角色：${cards.map(c => c.nameEn).join(', ')}`);
  if (skipBuild) return;

  console.log('\n2/3 构建相对路径前端包（VITE_TARGET=crazygames）...');
  runViteBuild();
  verifyBundle();

  console.log('\n3/3 打包 dist-crazygames.zip...');
  makeZip();
}

main();
