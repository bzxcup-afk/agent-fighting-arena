import { cpSync, existsSync, readdirSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** 当战役产物拆分到外部对象存储（VITE_DATA_BASE 或 ARENA_EXCLUDE_CAMPAIGNS=1）时，打包 dist 跳过 public/campaigns/ */
function copyPublicWithoutCampaigns(): Plugin {
  let publicDir = '';
  let outDir = '';
  return {
    name: 'arena-copy-public-without-campaigns',
    apply: 'build',
    configResolved(cfg) {
      publicDir = cfg.publicDir;
      outDir = resolve(cfg.root, cfg.build.outDir);
    },
    closeBundle() {
      if (!publicDir || !existsSync(publicDir)) return;
      for (const entry of readdirSync(publicDir, { withFileTypes: true })) {
        if (entry.name === 'campaigns') continue;
        cpSync(join(publicDir, entry.name), join(outDir, entry.name), { recursive: true });
      }
    },
  };
}

/** CrazyGames 构建将 crazygames.html 重命名为包根目录 index.html */
function renameCrazyGamesIndex(): Plugin {
  let outDir = '';
  return {
    name: 'arena-rename-crazygames-index',
    apply: 'build',
    configResolved(cfg) {
      outDir = resolve(cfg.root, cfg.build.outDir);
    },
    closeBundle() {
      const from = join(outDir, 'crazygames.html');
      const to = join(outDir, 'index.html');
      if (existsSync(from)) renameSync(from, to);
    },
  };
}

export default defineConfig(() => {
  const isCrazyGames = process.env.VITE_TARGET === 'crazygames';
  if (isCrazyGames) {
    return {
      base: './',
      publicDir: resolve(import.meta.dirname, '.cg-public'),
      resolve: { dedupe: ['@babylonjs/core', '@babylonjs/loaders'] },
      optimizeDeps: { exclude: ['quickjs-emscripten', 'quickjs-emscripten-core', '@jitl/quickjs-wasmfile-release-sync'] },
      build: {
        outDir: 'dist-crazygames',
        emptyOutDir: true,
        rollupOptions: {
          input: resolve(import.meta.dirname, 'crazygames.html'),
        },
      },
      plugins: [renameCrazyGamesIndex()],
      server: { host: '127.0.0.1', port: 5192, strictPort: true },
      preview: { host: '127.0.0.1', port: 5192, strictPort: true },
    };
  }

  const excludeCampaigns = Boolean(process.env.VITE_DATA_BASE?.trim() || process.env.ARENA_EXCLUDE_CAMPAIGNS === '1');
  return {
    // 渲染包和应用必须共用同一份 Babylon，否则 instanceof 判断和全局注册（glTF 加载器）会失效
    resolve: { dedupe: ['@babylonjs/core', '@babylonjs/loaders'] },
    // QuickJS 的 .wasm 用 new URL(…, import.meta.url) 加载；依赖预构建会把这个 URL 改坏（实测拿到的是 HTML）
    optimizeDeps: { exclude: ['quickjs-emscripten', 'quickjs-emscripten-core', '@jitl/quickjs-wasmfile-release-sync'] },
    build: excludeCampaigns ? { copyPublicDir: false } : {},
    plugins: excludeCampaigns ? [copyPublicWithoutCampaigns()] : [],
    server: { host: '127.0.0.1', port: 5190, strictPort: true },
    preview: { host: '127.0.0.1', port: 5190, strictPort: true },
  };
});
