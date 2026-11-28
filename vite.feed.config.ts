// The feed Mini App: only src/components/feed on Teact and Web A's styles, no messenger client.
// `npx vite build -c vite.feed.config.ts` → dist-feed/: index.html, app/feed.js, app/feed.css
// + app/feed-icons.woff2 (fixed names, so the feed server can embed them; pictures inlined).
import { resolve } from 'path';
import { defineConfig } from 'vite';

const STUBS = resolve(import.meta.dirname, 'src/feed-miniapp/stubs');

export default defineConfig({
  root: resolve(import.meta.dirname, 'src/feed-miniapp'),
  base: '/',
  publicDir: false,
  envPrefix: ['VITE_', 'TG_'],
  define: {
    APP_VERSION: JSON.stringify('feed'),
    // Web A's config reads these at import time
    'import.meta.env.TG_APP_ENV': JSON.stringify('production'),
  },
  resolve: {
    tsconfigPaths: true,
    alias: [
      // Web A's language packs come over MTProto; the feed has its own Russian texts
      { find: /^.*\/hooks\/useLang$/, replacement: resolve(STUBS, 'useLang.ts') },
      // The premium badge of Icon reads the global store
      { find: /^.*\/common\/icons\/Icon$/, replacement: resolve(STUBS, 'Icon.tsx') },
      // The rest reach the global store only to ask whether to animate, or draw what the feed never has
      { find: /^.*\/hooks\/useHistoryBack$/, replacement: resolve(STUBS, 'useHistoryBack.ts') },
      { find: /^.*\/common\/CustomEmoji$/, replacement: resolve(STUBS, 'Nothing.tsx') },
      { find: /^.*\/common\/Sparkles$/, replacement: resolve(STUBS, 'Nothing.tsx') },
      { find: /^.*\/common\/IconWithSpinner$/, replacement: resolve(STUBS, 'IconWithSpinner.tsx') },
      { find: /^.*\/animations\/useViewTransition$/, replacement: resolve(STUBS, 'useViewTransition.ts') },
      { find: /^.*\/helpers\/renderText$/, replacement: resolve(STUBS, 'renderText.tsx') },
      { find: /^.*\/util\/animateHorizontalScroll$/, replacement: resolve(STUBS, 'animateHorizontalScroll.ts') },
      { find: /^\.\/handleError$/, replacement: resolve(STUBS, 'handleError.ts') },
    ],
  },
  css: {
    modules: { localsConvention: 'camelCase', generateScopedName: '[hash:base64:6]' },
  },
  build: {
    outDir: resolve(import.meta.dirname, 'dist-feed'),
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2020',
    // Pictures are inlined; the icon font stays a file, so the stylesheet (and the first paint) does not wait for it
    assetsInlineLimit: (file: string) => !file.endsWith('.woff2'),
    cssCodeSplit: false,
    modulePreload: false,
    rolldownOptions: {
      output: {
        entryFileNames: 'app/feed.js',
        chunkFileNames: 'app/feed-[name].js',
        assetFileNames: (asset) => (asset.names?.[0]?.endsWith('.css') ? 'app/feed.css' : 'app/feed-[name][extname]'),
        codeSplitting: false,
      },
    },
  },
  server: { port: 1235, strictPort: true },
});
