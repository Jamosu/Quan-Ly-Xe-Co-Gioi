import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';
import { randomUUID } from 'node:crypto';
import type { Plugin } from 'vite';

function webVersion(): Plugin {
  const version = randomUUID();
  return {
    name: 'fleet-web-version',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { name: 'fleet-web-version', content: version } },
    ],
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'fleet-web-version.json',
        source: JSON.stringify({ version }),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), webVersion()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    globals: true,
    testTimeout: 15_000,
  },
});
