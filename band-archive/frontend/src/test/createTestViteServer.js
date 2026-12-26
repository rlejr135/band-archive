import { createServer } from 'vite';

export const createTestViteServer = (options) => createServer({
  ...options,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true },
});
