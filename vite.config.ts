import { defineConfig } from 'vite';

export default defineConfig({
  // Relative URLs, so dist/ works from any folder of a static host.
  base: './',
  server: { port: 5188, strictPort: true },
  preview: { port: 5189, strictPort: true },
  worker: { format: 'es' },
  build: { target: 'es2023', chunkSizeWarningLimit: 2500 },
});
