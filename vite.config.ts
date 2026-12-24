import { defineConfig } from 'vite';

export default defineConfig({
  assetsInclude: ['**/*.bin'],
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 700,
  },
});
