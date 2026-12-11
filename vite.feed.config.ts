import { resolve } from 'node:path';

import { defineConfig } from 'vite';

export default defineConfig({
  root: resolve(import.meta.dirname, 'src/feed-miniapp'),
  publicDir: false,
  build: {
    outDir: resolve(import.meta.dirname, 'dist-feed'),
    emptyOutDir: true,
    assetsDir: 'app',
  },
});
