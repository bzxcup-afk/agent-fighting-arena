import { defineConfig } from 'vitest/config';

/** 需要本机 Blender 4.5 的集成测试：pnpm test:blender */
export default defineConfig({
  test: {
    include: ['packages/*/test/integration/**/*.test.ts'],
    testTimeout: 900_000,
    hookTimeout: 900_000,
    fileParallelism: false,
  },
});
