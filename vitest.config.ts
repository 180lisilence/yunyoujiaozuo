import { defineConfig } from 'vitest/config'

/**
 * vitest 独立配置：不加载 vite.config.ts（避免 E 盘目录遍历被沙箱拦截）。
 * 纯逻辑测试不依赖 Three.js / DOM，环境用 node 即可。
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts'],
    globals: false,
  },
})
