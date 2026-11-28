import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/integration/**'],
    // agent-kit 等测试会在 worker 里真打对局、占满 CPU；不限并行时，按 5 秒默认超时写的轻量测试会随机超时（P2a 终审回归发现）
    maxWorkers: 6,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
