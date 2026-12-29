import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 4096,
    // @dimforge/rapier3d-compat embeds its compiled WASM binary (~4.3 MB raw / ~1.67 MB gzip).
    chunkSizeWarningLimit: 4500,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-three',
              test: /node_modules\/three/,
            },
            {
              name: 'vendor-rapier',
              test: /node_modules\/@dimforge\/rapier3d-compat/,
            },
            {
              name: 'vendor-recast',
              test: /node_modules\/(@recast-navigation|recast-navigation)/,
            },
          ],
        },
      },
    },
  },
  optimizeDeps: {
    exclude: [
      '@dimforge/rapier3d-compat',
      'recast-navigation',
      '@recast-navigation/core',
      '@recast-navigation/generators',
    ],
  },
});
