import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Local development server. The preview and smoke stacks serve the production build via nginx.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5272,
    strictPort: true,
    proxy: {
      '/api': process.env.WEBARCHI_APP_API_URL ?? 'http://localhost:3202',
    },
  },
});
