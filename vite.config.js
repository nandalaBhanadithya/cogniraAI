import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { handleAuthRequest, handleDbGatewayRequest } from './server/sharedDevStore.mjs'

function cogniraSharedDevApiPlugin() {
  return {
    name: 'cogniraai-shared-dev-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0];
        const isAuth = url === '/api/auth' || url === '/.netlify/functions/auth';
        const isDb = url === '/api/db-gateway' || url === '/.netlify/functions/db-gateway';
        if (!isAuth && !isDb) return next();
        if (req.method !== 'POST') return next();

        let raw = '';
        req.on('data', (chunk) => {
          raw += chunk;
        });
        req.on('end', () => {
          try {
            const body = raw ? JSON.parse(raw) : {};
            const result = isAuth ? handleAuthRequest(body) : handleDbGatewayRequest(body);
            res.statusCode = result.status || 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(result.data));
          } catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: err?.message || 'Server error' }));
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    cogniraSharedDevApiPlugin(),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/pdfjs-dist')) {
            return 'vendor-pdfjs';
          }
          if (id.includes('node_modules/@supabase')) {
            return 'vendor-supabase';
          }
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true
  }
})
