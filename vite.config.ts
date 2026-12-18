import { defineConfig } from 'vite'
import { resolve } from 'path'

export default defineConfig({
  // GitHub Pages 项目站子路径；本地 dev 下 BASE_URL 仍为 '/'
  base: '/yunyoujiaozuo/',
  server: {
    // 仅绑定本机回环，避免开发服务器暴露到局域网/公网（降低 dev-server 跨域读取面）
    host: '127.0.0.1',
    port: 5173,
    // 不在启动时自动打开浏览器
    open: false,
    // 收紧可被 dev server 读取的文件范围：仅工程目录，排除敏感与产物目录
    fs: {
      allow: ['..'],
      deny: [
        '.env',
        '.env.*',
        '**/.git/**',
        '**/node_modules/**/.env',
        '**/*.pem',
        '**/*.key',
        '**/secret/**',
      ],
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        achievements: resolve(__dirname, 'achievements.html'),
        spot: resolve(__dirname, 'spot.html'),
      },
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules')) {
            // 3d-tiles-renderer 体量较大且只在景点瓦片场景用到，独立分包
            if (id.includes('3d-tiles-renderer')) return 'tiles'
            // three 及其 examples 拆为独立 chunk，避免主包过大
            if (id.includes('three')) return 'three'
            return 'vendor'
          }
        },
      },
    },
  },
})
