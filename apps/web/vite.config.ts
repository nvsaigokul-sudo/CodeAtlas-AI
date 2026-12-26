import path from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
      '@codeatlas/shared': path.resolve(import.meta.dirname, '../../packages/shared/src/index.ts'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: false,
      },
      '/health': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: false,
      },
      '/ready': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: false,
      },
    },
  },
  worker: {
    rollupOptions: {
      output: {
        name: 'elkWorker',
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('@xyflow')) return 'xyflow';
          if (id.includes('recharts')) return 'recharts';
          if (id.includes('@codemirror') || id.includes('codemirror')) return 'codemirror';
          if (id.includes('elkjs')) return 'elkjs';
          if (id.includes('motion')) return 'motion';
          return undefined;
        },
      },
    },
  },
});
