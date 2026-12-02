import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// VITE_API_BASE 决定 API 根地址：
// - docker/nginx 部署：留空（同源 /api，nginx 反代）
// - Wails 桌面：构建时设为 http://127.0.0.1:17321
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_DEV_API || 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1200,
  },
})
