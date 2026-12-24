import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { open: '/dev.html' },
  build: { assetsDir: 'jogo', rollupOptions: { input: 'dev.html' } },
  test: { include: ['tests/**/*.test.ts'] },
} as any);
