import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { handleAuthRequest, handleDbGatewayRequest } from './server/sharedDevStore.mjs'

function cogniraSharedDevApiPlugin() {
  const emailKeys = ['GMAIL_USER', 'GMAIL_APP_PASSWORD', 'RESEND_API_KEY', 'BREVO_API_KEY',
    'EMAIL_WEBHOOK_URL', 'EMAIL_FROM', 'OTP_SECRET'];

  async function handleLocalEmail(req, res, body) {
    const host = req.headers.host || '';
    const origin = req.headers.origin;
    const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
    if (!loopback.includes(req.socket.remoteAddress) ||
        !/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host) ||
        (origin && origin !== `http://${host}`)) {
      res.statusCode = 403;
      res.end(JSON.stringify({ ok: false, error: 'Email endpoint is available from localhost only.' }));
      return;
    }
    const { default: sendEmail } = await import('./netlify/functions/send-email.js');
    const response = await sendEmail(new Request(`http://${host}/.netlify/functions/send-email`, {
      method: 'POST', headers: req.headers, body,
    }));
    res.statusCode = response.status;
    res.end(await response.text());
  }
  return {
    name: 'cogniraai-shared-dev-api',
    configureServer(server) {
      const env = loadEnv(server.config.mode, server.config.envDir, emailKeys);
      for (const key of emailKeys) {
        if (process.env[key] === undefined && env[key] !== undefined) process.env[key] = env[key];
      }
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0];
        const isAuth = url === '/api/auth' || url === '/.netlify/functions/auth';
        const isDb = url === '/api/db-gateway' || url === '/.netlify/functions/db-gateway';
        const isEmail = url === '/api/send-email' || url === '/.netlify/functions/send-email';
        if (!isAuth && !isDb && !isEmail) return next();
        if (req.method !== 'POST') return next();

        let raw = '';
        req.on('data', (chunk) => {
          if (!isEmail || raw.length <= 128 * 1024) raw += chunk;
        });
        req.on('end', async () => {
          try {
            if (isEmail) {
              res.setHeader('Content-Type', 'application/json');
              if (raw.length > 128 * 1024) {
                res.statusCode = 413;
                res.end(JSON.stringify({ ok: false, error: 'Email request is too large.' }));
                return;
              }
              await handleLocalEmail(req, res, raw);
              return;
            }
            const body = raw ? JSON.parse(raw) : {};
            const result = isAuth ? handleAuthRequest(body, req.headers.authorization) : handleDbGatewayRequest(body);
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
