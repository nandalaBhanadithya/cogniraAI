// netlify/functions/auth.mjs
import crypto from 'node:crypto';
import { MongoClient } from 'mongodb';

const DB_NAME = 'cogniraai_lms';
const JWT_SECRET = process.env.JWT_SECRET || 'cogniraai-rbac-hmac-key-2026';
let cachedClient = null;

async function getDb() {
  const uri = process.env.MONGODB_URI;
  if (!uri) return null;
  if (!cachedClient) {
    cachedClient = new MongoClient(uri, {
      maxPoolSize: 3,
      maxIdleTimeMS: 60000,
      serverSelectionTimeoutMS: 4000,
    });
    await cachedClient.connect();
  }
  return cachedClient.db(DB_NAME);
}

function hashPassword(password) {
  return crypto.createHash('sha256').update(String(password || '')).digest('hex');
}

function signServerJwt(user) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      status: user.status,
      mustChangePassword: Boolean(user.mustChangePassword),
      iat: nowSec,
      exp: nowSec + 60 * 60 * 8,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      },
    });
  }

  if (req.method !== 'POST') {
    return Response.json({ error: 'Method Not Allowed' }, { status: 405 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const db = await getDb().catch(() => null);
  if (!db) {
    return Response.json({ configured: false, fallback: true }, { status: 200 });
  }

  const usersCol = db.collection('users');
  const { action } = body || {};

  if (action === 'request_access') {
    const email = String(body.email || '').trim().toLowerCase();
    const existing = await usersCol.findOne({ email });
    if (existing) return Response.json({ error: 'Email already registered' }, { status: 409 });

    const doc = {
      id: `usr-${Date.now()}`,
      name: String(body.name || '').trim(),
      email,
      passwordHash: hashPassword(body.password),
      role: ['student', 'teacher', 'admin'].includes(body.role) ? body.role : 'student',
      status: 'pending',
      mustChangePassword: false,
      createdAt: new Date().toISOString(),
    };
    await usersCol.insertOne(doc);
    return Response.json({ ok: true, status: 'pending' }, { status: 201 });
  }

  if (action === 'login') {
    const email = String(body.email || '').trim().toLowerCase();
    const user = await usersCol.findOne({ email });
    if (!user || user.passwordHash !== hashPassword(body.password)) {
      return Response.json({ error: 'Invalid credentials' }, { status: 401 });
    }
    if (user.status !== 'active') {
      return Response.json({ ok: false, status: user.status }, { status: 403 });
    }
    const token = signServerJwt(user);
    return Response.json({ ok: true, token, role: user.role }, { status: 200 });
  }

  return Response.json({ error: 'Unsupported action' }, { status: 400 });
};
