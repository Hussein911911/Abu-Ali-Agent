import { defineConfig } from 'vite';
export default defineConfig({
  publicDir: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: 'dist/assets', emptyOutDir: false,
    lib: { entry: 'src/connector-ui.tsx', formats: ['es'], fileName: () => 'connector-ui.js', cssFileName: 'connector-ui' },
    target: 'es2022', sourcemap: false,
  },
  server: { host: '0.0.0.0', allowedHosts: ['.e2b.app'] },
});
