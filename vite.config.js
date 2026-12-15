import { defineConfig } from 'vite';

// Dev proxies: /ds -> DeepSeek API (avoids browser CORS), /ws -> local game WebSocket server
export default defineConfig({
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
