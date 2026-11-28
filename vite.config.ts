import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    port: 5173,
    open: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules')) {
            // three 及其 examples 拆为独立 chunk，避免主包过大
            if (id.includes('three')) return 'three'
            return 'vendor'
          }
        },
      },
    },
  },
})
