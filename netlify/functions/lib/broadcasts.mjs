import { staffRoles, verifiedAccount } from './access.mjs';

const BROADCAST_ACTIONS = new Set([
  'list_broadcasts',
  'publish_broadcast',
  'clear_broadcast',
  'dismiss_broadcast',
  'list_notifications',
  'mark_notifications_read',
  'delete_notifications',
]);

export function isBroadcastOrNotificationAction(action) {
  return BROADCAST_ACTIONS.has(action);
}

function getRequesterRole(req, body = null) {
  const headerRole = req.headers.get('x-user-role');
  const bodyRole = body?.userRole || body?.role;
  return String(headerRole || bodyRole || '').toLowerCase().trim();
}

export async function handleBroadcastOrNotification(req, db, body = {}) {
  const action = body?.action;
  if (!isBroadcastOrNotificationAction(action)) return null;

  const broadcastsCol = db.collection('broadcast_messages');
  const notificationsCol = db.collection('notifications');
  const actor = await verifiedAccount(req, db).catch(() => null);
  const role = actor?.role || getRequesterRole(req, body);
  const userId = String(actor?.id || body?.userId || body?.studentId || '').trim();

  if (action === 'list_broadcasts') {
    const broadcasts = await broadcastsCol.find({}).sort({ updatedAt: -1 }).limit(100).toArray();
    const activeBanner =
      broadcasts.find(
        (b) => b.active && (!userId || !(Array.isArray(b.dismissedBy) && b.dismissedBy.includes(userId)))
      ) || null;
    return Response.json({ ok: true, configured: true, activeBanner, broadcasts });
  }

  if (action === 'publish_broadcast') {
    if (!staffRoles.includes(role)) {
      return Response.json({ ok: false, error: 'Forbidden: Staff role required.' }, { status: 403 });
    }
    const cleanMsg = String(body?.message || '').trim();
    if (!cleanMsg) {
      return Response.json({ ok: false, error: 'Broadcast message is required.' }, { status: 400 });
    }
    const now = new Date().toISOString();
    const id = String(body?.id || `bc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    const doc = {
      _id: id,
      id,
      message: cleanMsg,
      tone: body?.tone || 'info',
      active: true,
      updatedBy: actor?.name || body?.updatedBy || 'Admin',
      updatedAt: body?.updatedAt || now,
      dismissedBy: [],
    };
    await broadcastsCol.updateMany({ active: true }, { $set: { active: false } });
    await broadcastsCol.updateOne({ _id: id }, { $set: doc }, { upsert: true });

    const notifId = `notif-${id}`;
    await notificationsCol.updateOne(
      { _id: notifId },
      {
        $set: {
          _id: notifId,
          id: notifId,
          broadcastId: id,
          type: 'broadcast',
          targetRole: 'all',
          recipientId: '',
          title: 'Broadcast Announcement',
          message: cleanMsg,
          tone: doc.tone,
          updatedBy: doc.updatedBy,
          createdAt: doc.updatedAt,
          readBy: [],
          deletedBy: [],
        },
      },
      { upsert: true }
    );
    return Response.json({ ok: true, configured: true, banner: doc });
  }

  if (action === 'clear_broadcast') {
    if (!staffRoles.includes(role)) {
      return Response.json({ ok: false, error: 'Forbidden: Staff role required.' }, { status: 403 });
    }
    await broadcastsCol.updateMany({ active: true }, { $set: { active: false } });
    return Response.json({ ok: true, configured: true });
  }

  if (action === 'dismiss_broadcast') {
    if (!userId) {
      return Response.json({ ok: false, error: 'userId is required.' }, { status: 400 });
    }
    const broadcastId = String(body?.broadcastId || '').trim();
    const filter = broadcastId ? { $or: [{ _id: broadcastId }, { id: broadcastId }] } : { active: true };
    const matched = await broadcastsCol.findOne(filter);
    if (matched) {
      const targetId = matched.id || matched._id;
      await broadcastsCol.updateOne({ _id: matched._id }, { $addToSet: { dismissedBy: userId } });
      await notificationsCol.updateOne(
        { _id: `notif-${targetId}` },
        {
          $setOnInsert: {
            _id: `notif-${targetId}`,
            id: `notif-${targetId}`,
            broadcastId: targetId,
            type: 'broadcast',
            targetRole: 'all',
            recipientId: '',
            title: 'Broadcast Announcement',
            message: matched.message,
            tone: matched.tone || 'info',
            updatedBy: matched.updatedBy || 'Admin',
            createdAt: matched.updatedAt || new Date().toISOString(),
            deletedBy: [],
          },
          $addToSet: { readBy: userId },
        },
        { upsert: true }
      );
    }
    return Response.json({ ok: true, configured: true });
  }

  if (action === 'list_notifications') {
    const docs = await notificationsCol.find({}).sort({ createdAt: -1 }).limit(200).toArray();
    const list = docs
      .filter((n) => {
        if (userId && Array.isArray(n.deletedBy) && n.deletedBy.includes(userId)) return false;
        const nRole = n.targetRole || 'student';
        if (nRole === 'all') return true;
        if (role && nRole !== role) return false;
        const recip = n.recipientId || n.studentId;
        if (userId && recip && recip !== userId) return false;
        return true;
      })
      .map((n) => ({
        ...n,
        id: n.id || n._id,
        read: Boolean(n.read || (userId && Array.isArray(n.readBy) && n.readBy.includes(userId))),
      }));
    return Response.json({ ok: true, notifications: list });
  }

  if (action === 'mark_notifications_read') {
    const notifId = body?.notificationId ? String(body.notificationId) : '';
    const filter = notifId ? { $or: [{ _id: notifId }, { id: notifId }] } : {};
    if (userId) {
      await notificationsCol.updateMany(
        { ...filter, targetRole: 'all' },
        { $addToSet: { readBy: userId } }
      );
    }
    await notificationsCol.updateMany(
      {
        ...filter,
        targetRole: { $ne: 'all' },
        ...(userId ? { $or: [{ recipientId: userId }, { studentId: userId }] } : {}),
      },
      { $set: { read: true } }
    );
    return Response.json({ ok: true });
  }

  if (action === 'delete_notifications') {
    const notifId = body?.notificationId ? String(body.notificationId) : '';
    if (userId) {
      await notificationsCol.updateMany(
        {
          ...(notifId ? { $or: [{ _id: notifId }, { id: notifId }] } : { readBy: userId }),
          targetRole: 'all',
        },
        { $addToSet: { deletedBy: userId } }
      );
    }
    await notificationsCol.deleteMany({
      ...(notifId ? { $or: [{ _id: notifId }, { id: notifId }] } : { read: true }),
      targetRole: { $ne: 'all' },
      ...(userId ? { $or: [{ recipientId: userId }, { studentId: userId }] } : {}),
    });
    return Response.json({ ok: true });
  }

  return null;
}
