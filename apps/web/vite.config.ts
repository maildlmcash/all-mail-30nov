import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const api = process.env.API_URL || 'http://localhost:8080';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    // Host header stays localhost:5173 so the API's same-origin checks match the browser's Origin.
    proxy: { '/api': { target: api, changeOrigin: false }, '/media': { target: api, changeOrigin: false } },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: { manualChunks: { react: ['react', 'react-dom'], engine: ['@aiw/renderer', '@aiw/templates'] } },
    },
  },
});
