import { test } from 'node:test';
import assert from 'node:assert/strict';

test('shared dev PDF storage preserves page scope and rejects unenrolled reads', async () => {
  process.env.LMS_ISOLATED_DEMO_MODE = 'true';
  const { handleAuthRequest, handleDbGatewayRequest } = await import('../server/sharedDevStore.mjs');
  const login = (email, password) => {
    const result = handleAuthRequest({ action: 'login', email, password });
    assert.equal(result.data.ok, true);
    return 'Bearer ' + result.data.token;
  };
  const teacher = login('aris.thorne@cognira.ai', 'Teacher@2026!');
  const student = login('alex.liu@cognira.ai', 'Student@2026!');
  const pages = Array.from({ length: 8 }, (_, index) => ({ pageNumber: index + 1, text: 'Page ' + (index + 1) }));
  for (const [id, courseId] of [['visible', 'pl_python_001'], ['hidden', 'other-course']]) {
    assert.equal(handleDbGatewayRequest({
      action: 'save_material', material: { id, title: id, courseId, moduleId: 'module', lectureId: 'lesson' },
      pdfVaultDoc: { totalPages: 8, pages }, chunks: pages,
    }, teacher).data.ok, true);
  }
  const list = handleDbGatewayRequest({ action: 'list_course_materials', courseIds: ['pl_python_001', 'other-course'] }, student);
  assert.deepEqual(list.data.materials.map(({ id }) => id), ['visible']);
  const read = (materialId, token) => handleDbGatewayRequest({ action: 'get_pdf_by_material', materialId }, token);
  assert.equal(read('hidden', student).data.found, false);
  assert.equal(read('visible').status, 401);
  const { pdfVault } = read('visible', student).data;
  assert.deepEqual(pdfVault.pages, pages);
  assert.deepEqual([pdfVault.chunks[7].pageStart, pdfVault.chunks[7].pageEnd, pdfVault.chunks[7].chunkIndex], [8, 8, 7]);
  assert.equal(pdfVault.chunks[7].courseId, 'pl_python_001');
  assert.equal(pdfVault.chunks[7].lectureId, 'lesson');
});
