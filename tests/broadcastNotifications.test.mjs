import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

test('broadcast banner dismissal persists per user and retains notification archive across student/teacher', async () => {
  const prevCwd = process.cwd();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cognira-broadcasts-'));
  process.chdir(tmpDir);

  try {
    const { handleDbGatewayRequest } = await import(
      new URL('../server/sharedDevStore.mjs', import.meta.url)
    );

    // 1. Publish a broadcast banner
    const pubRes = handleDbGatewayRequest({
      action: 'publish_broadcast',
      id: 'bc-exam-1',
      message: 'Exam deadline extended to Friday 11:59 PM.',
      tone: 'warning',
      updatedBy: 'Admin',
    });
    assert.equal(pubRes.status, 200);
    assert.equal(pubRes.data.ok, true);

    // 2. Both student and teacher see active banner + notification
    const stuBefore = handleDbGatewayRequest({ action: 'list_broadcasts', userId: 'stu-1' });
    assert.equal(stuBefore.data.activeBanner?.id, 'bc-exam-1');

    const stuNotifsBefore = handleDbGatewayRequest({
      action: 'list_notifications',
      userId: 'stu-1',
      role: 'student',
    });
    assert.equal(
      stuNotifsBefore.data.notifications.some((n) => n.broadcastId === 'bc-exam-1'),
      true
    );

    // 3. Student dismisses the top banner; banner hides for stu-1 but remains visible for teacher-1
    const dismissRes = handleDbGatewayRequest({
      action: 'dismiss_broadcast',
      broadcastId: 'bc-exam-1',
      userId: 'stu-1',
    });
    assert.equal(dismissRes.status, 200);

    const stuAfter = handleDbGatewayRequest({ action: 'list_broadcasts', userId: 'stu-1' });
    assert.equal(stuAfter.data.activeBanner, null);
    assert.equal(stuAfter.data.broadcasts.length, 1);

    const teacherAfter = handleDbGatewayRequest({ action: 'list_broadcasts', userId: 'teacher-1' });
    assert.equal(teacherAfter.data.activeBanner?.id, 'bc-exam-1');

    // 4. Dismissed broadcast is still preserved in Notifications & Teacher/Student archive
    const stuNotifsAfter = handleDbGatewayRequest({
      action: 'list_notifications',
      userId: 'stu-1',
      role: 'student',
    });
    const preserved = stuNotifsAfter.data.notifications.find((n) => n.broadcastId === 'bc-exam-1');
    assert.ok(preserved);
    assert.equal(preserved.read, true);
  } finally {
    process.chdir(prevCwd);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
