import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Các file dùng chung một CSDL test nên chạy lần lượt.
    fileParallelism: false,
  },
});
