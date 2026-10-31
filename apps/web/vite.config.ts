import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Local development server. The preview and smoke stacks serve the production build via nginx.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5272,
    strictPort: true,
    proxy: {
      // The Host header stays the browser's (a string target would rewrite it to the app-api's):
      // the app-api compares the Origin of a cookie mutation with its own host (ADR-0016).
      '/api': {
        target: process.env.WEBARCHI_APP_API_URL ?? 'http://localhost:3202',
        changeOrigin: false,
      },
    },
  },
});
