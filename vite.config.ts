import { defineConfig, type Plugin } from 'vite';

/** The scene is its own chunk so the page can paint first, but there is no reason to discover it late. */
const preloadScene = (): Plugin => ({
  name: 'preload-scene',
  transformIndexHtml: {
    order: 'post',
    handler(_html, { bundle }) {
      const scene = Object.values(bundle ?? {}).find((c) => c.type === 'chunk' && c.name === 'stage');
      return scene ? [{ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `/${scene.fileName}` }, injectTo: 'head' }] : [];
    },
  },
});

export default defineConfig({
  assetsInclude: ['**/*.bin'],
  plugins: [preloadScene()],
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 700,
  },
});
