import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { handleAuthRequest, handleDbGatewayRequest } from './server/sharedDevStore.mjs'

const sharedRoutes = {
  auth: () => import('./netlify/functions/auth.mjs'),
  'db-gateway': () => import('./netlify/functions/db-gateway.mjs'),
  playlists: () => import('./netlify/functions/playlists.mjs'),
  progress: () => import('./netlify/functions/progress.mjs'),
  documents: () => import('./netlify/functions/documents.mjs'),
}
const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1']
const localGatewayActions = new Set([
  'list_video_notes', 'get_lecture_note', 'save_video_note', 'save_lecture_note', 'delete_video_note',
  'get_pdf_page_progress', 'save_pdf_page_progress', 'list_notifications', 'list_student_notifications',
  'mark_notifications_read', 'mark_student_notifications_read', 'update_published_quiz',
  'get_student_completion_metrics',
])

function cogniraSharedDevApiPlugin() {
  const emailKeys = ['GMAIL_USER', 'GMAIL_APP_PASSWORD', 'RESEND_API_KEY', 'BREVO_API_KEY',
    'EMAIL_WEBHOOK_URL', 'EMAIL_FROM', 'OTP_SECRET'];
  const serverKeys = [...emailKeys, 'MONGODB_URI', 'JWT_SECRET', 'GOOGLE_DRIVE_ENROLLED_PLAYBACK',
    'LMS_BOOTSTRAP_ADMIN_PASSWORD', 'BOOTSTRAP_ADMIN_EMAIL', 'BOOTSTRAP_ADMIN_PASSWORD', 'BOOTSTRAP_ADMIN_NAME',
    'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];

  async function handleLocalEmail(req, res, body) {
    const host = req.headers.host || '';
    const origin = req.headers.origin;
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
      const isolatedDemo = server.config.mode === 'demo';
      if (isolatedDemo) process.env.LMS_ISOLATED_DEMO_MODE = 'true';
      const env = loadEnv(server.config.mode, server.config.envDir, serverKeys);
      for (const key of serverKeys) {
        if (process.env[key] === undefined && env[key] !== undefined) process.env[key] = env[key];
      }
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0];
        const route = url?.match(/^\/(?:api|\.netlify\/functions)\/([^/]+)/)?.[1];
        const shared = !isolatedDemo && Boolean(process.env.MONGODB_URI && Object.hasOwn(sharedRoutes, route));
        const isAuth = url === '/api/auth' || url === '/.netlify/functions/auth';
        const isDb = url === '/api/db-gateway' || url === '/.netlify/functions/db-gateway';
        const isEmail = url === '/api/send-email' || url === '/.netlify/functions/send-email';
        if (!shared && !isAuth && !isDb && !isEmail) return next();
        if (!shared && req.method !== 'POST') return next();

        let raw = '';
        req.on('data', (chunk) => {
          if (raw.length <= (isEmail ? 128 * 1024 : 6 * 1024 * 1024)) raw += chunk;
        });
        req.on('end', async () => {
          try {
            if (isAuth && !loopback.includes(req.socket.remoteAddress)) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: false, error: 'Local sign-in is available from localhost only.' }));
              return;
            }
            if (shared) {
              const payload = isDb && raw && raw.length <= 6 * 1024 * 1024 ? JSON.parse(raw) : null;
              if (localGatewayActions.has(payload?.action)) {
                const result = handleDbGatewayRequest(payload);
                res.statusCode = result.status || 200;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify(result.data));
                return;
              }
              res.setHeader('Content-Type', 'application/json');
              res.setHeader('X-Cognira-Data-Mode', 'shared');
              if (!loopback.includes(req.socket.remoteAddress)) {
                res.statusCode = 403;
                res.end(JSON.stringify({ ok: false, error: 'Shared development API is available from localhost only.' }));
                return;
              }
              if ((process.env.JWT_SECRET || '').length < 32 || raw.length > 6 * 1024 * 1024) {
                res.statusCode = raw.length > 6 * 1024 * 1024 ? 413 : 503;
                res.end(JSON.stringify({ ok: false, error: res.statusCode === 413 ? 'Request is too large.' : 'Shared API requires the server JWT secret.' }));
                return;
              }
              const { default: handler } = await sharedRoutes[route]();
              const request = new Request(new URL(req.url, 'http://localhost'), {
                method: req.method, headers: req.headers, ...(raw ? { body: raw } : {}),
              });
              const response = await handler(request);
              res.statusCode = response.status;
              response.headers.forEach((value, key) => res.setHeader(key, value));
              res.end(Buffer.from(await response.arrayBuffer()));
              return;
            }
            if (isEmail) {
              res.setHeader('Content-Type', 'application/json');
              if (isolatedDemo) {
                res.statusCode = 403;
                res.end(JSON.stringify({ ok: false, error: 'Email delivery is disabled in isolated demo mode.' }));
                return;
              }
              if (raw.length > 128 * 1024) {
                res.statusCode = 413;
                res.end(JSON.stringify({ ok: false, error: 'Email request is too large.' }));
                return;
              }
              await handleLocalEmail(req, res, raw);
              return;
            }
            const body = raw ? JSON.parse(raw) : {};
            const result = isAuth ? handleAuthRequest(body, req.headers.authorization) : handleDbGatewayRequest(body, req.headers.authorization);
            res.statusCode = result.status || 200;
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('X-Cognira-Data-Mode', 'local');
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

export default defineConfig(({ mode }) => ({
  envPrefix: mode === 'demo' ? 'VITE_ISOLATED_DEMO_' : 'VITE_',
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
}))
