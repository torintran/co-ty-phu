import { defineConfig } from 'vite';

// Dev proxies: /ds -> DeepSeek API (avoids browser CORS), /ws -> local game WebSocket server
export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three/')) return 'three-vendor';
        },
      },
    },
  },
  server: {
    proxy: {
      '/ds': {
        target: 'https://api.deepseek.com',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/ds/, ''),
      },
      '/ws': {
        target: 'ws://localhost:8081',
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
