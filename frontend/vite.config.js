import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Vite configuration for local development and production builds.
export default defineConfig({
  // Enables React Fast Refresh and JSX transformation.
  plugins: [react()],

  server: {
    // Proxies API and health requests from http://localhost:5173 to Spring Boot on port 8080
    // so cookies and CSRF tokens stay same-origin during local development (no CORS needed).
    proxy: {
      '/api': 'http://localhost:8080',
      '/actuator': 'http://localhost:8080',
    },
  },
});
