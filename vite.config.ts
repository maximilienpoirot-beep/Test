import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { jarvisPlugin } from './server/jarvisProxy.ts';

// La racine du dépôt héberge déjà d'autres pages (météo, Bulleville) :
// le simulateur a sa propre entrée HTML dans simulateur/.
export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [react(), tailwindcss(), jarvisPlugin()],
  worker: { format: 'es' },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1500,
    rollupOptions: { input: 'simulateur/index.html' },
  },
  test: { include: ['src/**/*.test.ts'], environment: 'node', testTimeout: 30000 },
});
