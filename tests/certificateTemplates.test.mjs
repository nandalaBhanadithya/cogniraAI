import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { handleCertificateTemplates } from '../netlify/functions/lib/certificate-templates.mjs';

test('an admin saves layout fields and an authenticated learner reads the persisted course template', async (t) => {
  const prior = process.env.JWT_SECRET;
  const secret = 'certificate-template-testing-signature-secret';
  process.env.JWT_SECRET = secret;
  t.after(() => {
    if (prior === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prior;
  });
  const saved = new Map();
  const admin = { id: 'admin', role: 'admin', email: 'admin@example.test', status: 'active' };
  const student = { id: 'student', role: 'student', email: 'student@example.test', status: 'active' };
  const db = {
    collection(name) {
      if (name === 'users') return {
        find: ({ id }) => ({ limit: () => ({ toArray: async () => [admin, student].filter((user) => user.id === id) }) }),
      };
      assert.equal(name, 'certificate_templates');
      return {
        updateOne: async ({ _id }, { $set }, options) => { assert.equal(options.upsert, true); saved.set(_id, $set); },
        find: ({ _id }) => ({ project: () => ({ toArray: async () => _id.$in.map((id) => saved.get(id)).filter(Boolean) }) }),
      };
    },
  };
  function requestFor(user) {
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const input = `${encode({ alg: 'HS256' })}.${encode({ sub: user.id, email: user.email, exp: Math.floor(Date.now() / 1000) + 60 })}`;
    const signature = createHmac('sha256', secret).update(input).digest('base64url');
    return new Request('http://localhost/api/db-gateway', { method: 'POST', headers: { Authorization: `Bearer ${input}.${signature}` } });
  }
  const template = {
    copy: { title: 'Course Credential', signerRole: 'Program Lead' },
    logoUrl: 'data:image/png;base64,AA==',
    secondaryLogoUrl: 'data:image/png;base64,AQ==',
    skills: ['Python', 'Data Structures'],
  };
  const save = { action: 'save_certificate_template', courseId: 'python-course', template };
  assert.equal((await handleCertificateTemplates(requestFor(student), db, save)).status, 403);
  assert.equal((await handleCertificateTemplates(requestFor(admin), db, save)).status, 200);
  assert.equal(saved.get('python-course').layoutVersion, 2);
  const loaded = await handleCertificateTemplates(requestFor(student), db, { ...save, action: 'get_certificate_templates' });
  const { templates } = await loaded.json();
  assert.equal(templates[0].secondaryLogoUrl, template.secondaryLogoUrl);
  assert.equal(templates[0].copy.signerRole, 'Program Lead');
  assert.deepEqual(templates[0].skills, template.skills);
});
