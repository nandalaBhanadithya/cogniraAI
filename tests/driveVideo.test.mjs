import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';
import driveVideo from '../netlify/functions/drive-video.mjs';

test('private Drive playback checks the LMS account and serves seekable byte ranges', async (t) => {
  const fileId = 'mockDriveFile123';
  const endpoint = `https://lms.example/api/drive-video/${fileId}`;
  const learner = 'permitted-learner';
  const secret = 'mock-secret-for-this-test-only-123456';
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const config = {
    JWT_SECRET: secret,
    GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: 'video@example.invalid',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    }),
    GOOGLE_DRIVE_VIDEO_ACCESS: JSON.stringify({ [fileId]: [learner] }),
  };
  const previous = Object.fromEntries(Object.keys(config).map((key) => [key, process.env[key]]));
  Object.assign(process.env, config);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  function session(sub) {
    const header = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
    const payload = Buffer.from(JSON.stringify({
      sub, status: 'active', exp: Math.floor(Date.now() / 1000) + 600,
    })).toString('base64url');
    const unsigned = `${header}.${payload}`;
    const signature = createHmac('sha256', secret).update(unsigned).digest('base64url');
    return `Bearer ${unsigned}.${signature}`;
  }

  assert.equal((await driveVideo(new Request(endpoint))).status, 401);
  const denied = await driveVideo(new Request(endpoint, {
    method: 'POST', headers: { Authorization: session('another-learner') },
  }));
  assert.equal(denied.status, 403);

  const allowed = await driveVideo(new Request(endpoint, {
    method: 'POST', headers: { Authorization: session(learner) },
  }));
  assert.equal(allowed.status, 200);
  const setCookie = allowed.headers.get('Set-Cookie');
  assert.match(setCookie, /HttpOnly; SameSite=Strict; Secure/);
  const cookie = setCookie.split(';')[0];

  const upstream = t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      return Response.json({ access_token: 'mock-token', expires_in: 3600 });
    }
    assert.equal(new URL(url).pathname, `/drive/v3/files/${fileId}`);
    assert.equal(options.headers.Range, 'bytes=20-23');
    assert.equal(options.headers.Authorization, 'Bearer mock-token');
    return new Response(new Uint8Array([1, 2, 3, 4]), {
      status: 206,
      headers: { 'Content-Type': 'video/mp4', 'Content-Range': 'bytes 20-23/80', 'Content-Length': '4' },
    });
  });
  const video = await driveVideo(new Request(endpoint, { headers: { Cookie: cookie, Range: 'bytes=20-23' } }));
  assert.equal(video.status, 206);
  assert.equal(video.headers.get('Content-Range'), 'bytes 20-23/80');
  assert.equal(video.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual([...new Uint8Array(await video.arrayBuffer())], [1, 2, 3, 4]);
  assert.equal(upstream.mock.callCount(), 2);

  process.env.GOOGLE_DRIVE_VIDEO_ACCESS = JSON.stringify({ [fileId]: [] });
  const revoked = await driveVideo(new Request(endpoint, { headers: { Cookie: cookie } }));
  assert.equal(revoked.status, 403);
  assert.equal(upstream.mock.callCount(), 2);
});
