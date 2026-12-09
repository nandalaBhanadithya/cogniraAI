import { createHmac, sign, timingSafeEqual } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { activeAccount, enrollmentPlaybackEnabled, verifiedAccount } from './lib/access.mjs';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const MAX_CHUNK = 4 * 1024 * 1024;
const FILE_ID = /^[A-Za-z0-9_-]{10,128}$/;
const CACHE_HEADERS = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
let driveToken;
let pendingToken;

let connection;
async function getDatabase() {
  if (!process.env.MONGODB_URI) return null;
  if (!connection) {
    const client = new MongoClient(process.env.MONGODB_URI, { maxPoolSize: 3, serverSelectionTimeoutMS: 4000 });
    connection = client.connect().catch(() => { connection = null; return null; });
  }
  return (await connection)?.db('cogniraai_lms') || null;
}

export async function canPlayEnrolledVideo(db, { lessonId, fileId, account }) {
  if (!account || typeof lessonId !== 'string' || !lessonId || lessonId.length > 200) return false;
  const lesson = await db.collection('playlist_items').findOne({ _id: lessonId });
  if (!lesson) return false;
  const courseId = lesson.playlist_id || lesson.playlistId;
  const video = String(lesson.video_url || lesson.embedUrl || '');
  let driveId;
  try {
    const source = new URL(video);
    if (source.origin !== 'https://drive.google.com') return false;
    driveId = source.pathname.match(/^\/file\/d\/([\w-]+)/)?.[1] ||
      (['/open', '/uc'].includes(source.pathname) ? source.searchParams.get('id') : null);
  } catch {
    return false;
  }
  if (driveId !== fileId || typeof courseId !== 'string' || !courseId) return false;
  return Boolean(await db.collection('private_course_rosters').findOne({ _id: courseId, students: account.id }));
}

function reply(status, message, headers = {}) {
  return Response.json({ message }, { status, headers: { ...CACHE_HEADERS, ...headers } });
}

function signature(value, secret) {
  return createHmac('sha256', secret).update(value).digest();
}

function validSignature(value, encoded, secret) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(encoded || '')) return false;
  return timingSafeEqual(signature(value, secret), Buffer.from(encoded, 'base64url'));
}

function getSession(req, secret, now) {
  const token = req.headers.get('authorization')?.match(/^Bearer ([^.]+\.[^.]+\.[^.]+)$/i)?.[1];
  if (!token) return null;
  const [header, payload, mac] = token.split('.');
  if (!validSignature(`${header}.${payload}`, mac, secret)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (typeof claims.sub === 'string' && Number.isSafeInteger(claims.exp) && claims.exp > now) return claims;
  } catch {
    return null;
  }
  return null;
}

async function getDriveToken(credential) {
  if (driveToken?.expiresAt > Date.now() + 60_000) return driveToken.value;
  if (!pendingToken) {
    pendingToken = (async () => {
      const iat = Math.floor(Date.now() / 1000);
      const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
      const claims = Buffer.from(JSON.stringify({
        iss: credential.client_email, scope: DRIVE_SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600,
      })).toString('base64url');
      const assertion = `${header}.${claims}`;
      const mac = sign('RSA-SHA256', Buffer.from(assertion), credential.private_key).toString('base64url');
      const response = await fetch(TOKEN_URL, {
        method: 'POST',
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion: `${assertion}.${mac}`,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('Drive token request failed');
      const token = await response.json();
      if (!token.access_token || !Number.isFinite(token.expires_in)) throw new Error('Invalid Drive token');
      driveToken = { value: token.access_token, expiresAt: Date.now() + token.expires_in * 1000 };
      return driveToken.value;
    })().finally(() => { pendingToken = null; });
  }
  return pendingToken;
}

export default async function driveVideo(req) {
  const url = new URL(req.url);
  const fileId = url.pathname.split('/').at(-1);
  if (!FILE_ID.test(fileId)) return reply(404, 'Video unavailable.');
  const secret = process.env.JWT_SECRET;
  const credentialJson = process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON;
  const accessJson = process.env.GOOGLE_DRIVE_VIDEO_ACCESS;
  const enrolledMode = enrollmentPlaybackEnabled();
  if (!secret || secret.length < 32 || !credentialJson || (!enrolledMode && !accessJson)) {
    return reply(503, 'Private Drive playback is awaiting server configuration.');
  }

  let credential;
  let allowedUsers;
  try {
    credential = JSON.parse(credentialJson);
    if (!enrolledMode) allowedUsers = JSON.parse(accessJson)?.[fileId];
  } catch {
    return reply(503, 'Private Drive playback is awaiting server configuration.');
  }
  if (!credential?.client_email || !credential?.private_key) return reply(503, 'Drive credentials are incomplete.');
  if (!enrolledMode && !Array.isArray(allowedUsers)) return reply(404, 'Video unavailable.');

  const db = enrolledMode ? await getDatabase() : null;
  if (enrolledMode && !db) return reply(503, 'Course enrollment service unavailable.');
  const now = Math.floor(Date.now() / 1000);
  const path = `/api/drive-video/${fileId}`;
  const cookieName = 'lms_drive_playback';
  if (req.method === 'POST') {
    const session = getSession(req, secret, now);
    if (!session || session.status !== 'active') return reply(401, 'Sign in to the LMS online to play this Drive video.');
    const lessonId = url.searchParams.get('lesson');
    const account = enrolledMode ? await verifiedAccount(req, db) : null;
    const allowed = enrolledMode
      ? await canPlayEnrolledVideo(db, { lessonId, fileId, account })
      : allowedUsers.includes(session.sub) && !session.mustChangePassword;
    if (!allowed) return reply(403, 'This LMS account is not enrolled for this Drive lesson.');
    const payload = Buffer.from(JSON.stringify({
      fileId, sub: session.sub, exp: session.exp, lessonId, email: session.email, enrolledMode,
    })).toString('base64url');
    const mac = signature(`drive-video:${payload}`, secret).toString('base64url');
    const secure = url.protocol === 'https:' ? '; Secure' : '';
    return reply(200, 'Playback authorized.', {
      'Set-Cookie': `${cookieName}=${payload}.${mac}; Path=${path}; Max-Age=${session.exp - now}; HttpOnly; SameSite=Strict${secure}`,
    });
  }

  if (req.method !== 'GET') return reply(405, 'Method unavailable.', { Allow: 'GET, POST' });
  const cookie = req.headers.get('cookie')?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${cookieName}=`));
  const [payload, mac] = cookie?.slice(cookieName.length + 1).split('.') || [];
  if (!payload || !validSignature(`drive-video:${payload}`, mac, secret)) return reply(401, 'Playback authorization required.');
  try {
    const grant = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (grant.fileId !== fileId || grant.exp <= now || Boolean(grant.enrolledMode) !== enrolledMode) {
      return reply(403, 'Playback authorization expired.');
    }
    const allowed = enrolledMode
      ? await canPlayEnrolledVideo(db, {
          lessonId: grant.lessonId, fileId, account: await activeAccount(db, grant.sub, grant.email),
        })
      : allowedUsers.includes(grant.sub);
    if (!allowed) return reply(403, 'Playback authorization was revoked.');
  } catch {
    return reply(401, 'Playback authorization required.');
  }

  const range = (req.headers.get('range') || 'bytes=0-').match(/^bytes=(\d+)-(\d*)$/);
  if (!range) return reply(416, 'Unsupported video byte range.');
  const start = Number(range[1]);
  const end = range[2] ? Number(range[2]) : start + MAX_CHUNK - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) {
    return reply(416, 'Invalid video byte range.');
  }

  try {
    const token = await getDriveToken(credential);
    const upstream = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Range: `bytes=${start}-${Math.min(end, start + MAX_CHUNK - 1)}`,
      },
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(20000)]),
    });
    const contentRange = upstream.headers.get('content-range');
    if (upstream.status === 416) {
      await upstream.body?.cancel();
      return reply(416, 'Video range unavailable.', contentRange ? { 'Content-Range': contentRange } : {});
    }
    const mime = upstream.headers.get('content-type')?.split(';')[0];
    const length = Number(upstream.headers.get('content-length'));
    const deliveredRange = contentRange?.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
    const deliveredEnd = Number(deliveredRange?.[2]);
    if (upstream.status !== 206 || !deliveredRange || Number(deliveredRange[1]) !== start ||
        deliveredEnd < start || deliveredEnd > Math.min(end, start + MAX_CHUNK - 1) ||
        !/^video\/[a-z0-9.+-]+$/i.test(mime || '') || length > MAX_CHUNK) {
      await upstream.body?.cancel();
      return reply(502, 'Drive could not stream this file. Check the service account’s Viewer access and the file format.');
    }
    return new Response(upstream.body, {
      status: 206,
      headers: {
        ...CACHE_HEADERS,
        'Accept-Ranges': 'bytes',
        'Content-Type': mime,
        'Content-Range': contentRange,
        ...(length > 0 ? { 'Content-Length': String(length) } : {}),
      },
    });
  } catch {
    return reply(502, 'Drive playback is temporarily unavailable.');
  }
}
