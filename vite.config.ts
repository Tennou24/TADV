import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    host: true,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'react-vendor';
          if (id.includes('node_modules/zod')) return 'validation';
          if (id.includes('node_modules/dexie')) return 'storage';
          if (id.includes('node_modules/fflate') || id.includes('node_modules/jsonrepair')) return 'data-utils';
          if (id.includes('node_modules/lucide-react')) return 'icons';
          if (id.includes('node_modules/@capacitor')) return 'native';
          return undefined;
        },
      },
    },
  },
});
