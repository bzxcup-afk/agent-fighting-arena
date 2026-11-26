import { defineConfig } from 'vite';

export default defineConfig({
  // 渲染包和应用必须共用同一份 Babylon，否则 instanceof 判断和全局注册（glTF 加载器）会失效
  resolve: { dedupe: ['@babylonjs/core', '@babylonjs/loaders'] },
  server: { host: '127.0.0.1', port: 5190, strictPort: true },
  preview: { host: '127.0.0.1', port: 5190, strictPort: true },
});
