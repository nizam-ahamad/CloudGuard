const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const authMiddleware = require('../middleware/auth');

function resolveUserObjectId(req) {
  const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
  if (!rawUserId || !mongoose.Types.ObjectId.isValid(String(rawUserId))) {
    return null;
  }
  return new mongoose.Types.ObjectId(String(rawUserId));
}

// GET /api/notifications — Return latest 20 notifications + unreadCount
router.get('/', authMiddleware, async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const userObjId = resolveUserObjectId(req);
    if (!userObjId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ recipientId: userObjId })
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
      Notification.countDocuments({ recipientId: userObjId, isRead: false }),
    ]);

    return res.status(200).json({
      notifications,
      unreadCount,
    });
  } catch (err) {
    console.error('Error fetching notifications:', err);
    return res.status(500).json({ error: 'Failed to load notifications' });
  }
});

// PATCH /api/notifications/mark-toasted — Suppress repeat floating toasts once shown
router.patch('/mark-toasted', authMiddleware, async (req, res) => {
  try {
    const userObjId = resolveUserObjectId(req);
    if (!userObjId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    await Notification.updateMany(
      { recipientId: userObjId, toastShown: false },
      { $set: { toastShown: true } }
    );

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error('Error marking notifications toasted:', err);
    return res.status(500).json({ error: 'Failed to update notifications' });
  }
});

// PATCH /api/notifications/read-all — Mark all notifications for user as read + toasted
router.patch('/read-all', authMiddleware, async (req, res) => {
  try {
    const userObjId = resolveUserObjectId(req);
    if (!userObjId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    await Notification.updateMany(
      {
        recipientId: userObjId,
        $or: [{ isRead: false }, { toastShown: false }],
      },
      { $set: { isRead: true, toastShown: true } }
    );

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error('Error marking all notifications read:', err);
    return res.status(500).json({ error: 'Failed to mark notifications read' });
  }
});

// PATCH /api/notifications/:id/read — Mark single notification read + toasted
router.patch('/:id/read', authMiddleware, async (req, res) => {
  try {
    const userObjId = resolveUserObjectId(req);
    if (!userObjId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(String(id))) {
      return res.status(400).json({ error: 'Valid notification id is required' });
    }

    const updated = await Notification.findOneAndUpdate(
      { _id: id, recipientId: userObjId },
      { $set: { isRead: true, toastShown: true } },
      { new: true }
    ).lean();

    if (!updated) {
      return res.status(404).json({ error: 'Notification not found' });
    }

    return res.status(200).json({ success: true, notification: updated });
  } catch (err) {
    console.error('Error marking notification read:', err);
    return res.status(500).json({ error: 'Failed to mark notification read' });
  }
});

module.exports = router;
