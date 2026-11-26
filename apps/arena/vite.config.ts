import { defineConfig } from 'vite';

export default defineConfig({
  // 渲染包和应用必须共用同一份 Babylon，否则 instanceof 判断和全局注册（glTF 加载器）会失效
  resolve: { dedupe: ['@babylonjs/core', '@babylonjs/loaders'] },
  // QuickJS 的 .wasm 用 new URL(…, import.meta.url) 加载；依赖预构建会把这个 URL 改坏（实测拿到的是 HTML）
  optimizeDeps: { exclude: ['quickjs-emscripten', 'quickjs-emscripten-core', '@jitl/quickjs-wasmfile-release-sync'] },
  server: { host: '127.0.0.1', port: 5190, strictPort: true },
  preview: { host: '127.0.0.1', port: 5190, strictPort: true },
});
