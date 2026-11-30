import { defineConfig } from 'vite';

export default defineConfig({
  // relative asset paths so the build works from any sub-path (static hosts, artifact pages)
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
  worker: { format: 'es' },
});
