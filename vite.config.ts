// Build: the TypeScript game in js/src/ becomes ONE classic script, js/prism-break.js (Three.js and GSAP
// bundled in, no imports at runtime), which the hand-written index.html loads. The output is committed, so the
// game plays from any static server with no Node, no network and no CDN. Run: npm run build
import { defineConfig } from 'vite'

export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'js',
    emptyOutDir: false,
    target: 'es2020',
    sourcemap: false,
    minify: true,
    reportCompressedSize: true,
    lib: {
      entry: 'js/src/main.ts',
      name: 'PrismBreak',
      formats: ['iife'],
      fileName: () => 'prism-break.js',
    },
  },
})
