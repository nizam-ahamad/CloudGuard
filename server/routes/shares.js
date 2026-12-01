const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { S3Client, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const Share = require('../models/Share');
const ShareLink = require('../models/ShareLink');
const File = require('../models/File');
const Folder = require('../models/Folder');
const User = require('../models/User');
const Notification = require('../models/Notification');
const authMiddleware = require('../middleware/auth');
const { buildTenantQuery } = require('../utils/tenantQuery');
const { applyCdnToUrl } = require('../utils/cdnHelper');

const s3Client = new S3Client({
  region: process.env.AWS_REGION || 'eu-central-003',
  ...(process.env.AWS_ENDPOINT ? { endpoint: process.env.AWS_ENDPOINT } : {}),
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

function getBucketName() {
  return process.env.AWS_S3_BUCKET || process.env.AWS_BUCKET_NAME || process.env.AWS_S3_BUCKET_NAME;
}

const RISKY_PUBLIC_EXEC_REGEX = /\.(exe|dll|msi|bat|cmd|ps1|vbs|jar|scr|apk|sh|com|pif|hta)$/i;

async function signDirectThumbnailUrl(thumbnailKey, expiresIn = 3600) {
  const bucket = getBucketName();
  if (!thumbnailKey || !bucket) return null;
  try {
    return await getSignedUrl(
      s3Client,
      new GetObjectCommand({
        Bucket: bucket,
        Key: thumbnailKey,
      }),
      { expiresIn }
    );
  } catch (err) {
    console.warn('[Shares] Failed to sign direct thumbnail URL:', err.message);
    return null;
  }
}

async function signDirectPdfPreviewUrl(file) {
  const bucket = getBucketName();
  if (!file?.s3Key || !bucket) return null;
  const mime = String(file.mimeType || file.mimetype || '').toLowerCase();
  const name = String(file.originalName || file.name || '').toLowerCase();
  if (mime !== 'application/pdf' && !name.endsWith('.pdf')) {
    return null;
  }
  try {
    return await getSignedUrl(
      s3Client,
      new GetObjectCommand({
        Bucket: bucket,
        Key: file.s3Key,
      }),
      { expiresIn: 3600 }
    );
  } catch (err) {
    console.warn('[Shares] Failed to sign direct PDF preview URL:', err.message);
    return null;
  }
}

/**
 * Verifies whether `folderId` is directly shared with `recipientId` OR is a descendant
 * of an active, non-trashed Folder shared with `recipientId`.
 * Walks up parentId / parentFolder with cycle protection and checks isTrash at every level.
 */
async function verifySharedFolderAccess(folderId, recipientId) {
  if (!folderId || !mongoose.Types.ObjectId.isValid(String(folderId))) {
    return { authorized: false };
  }

  const visited = new Set();
  const chain = [];
  let currentId = String(folderId);
  let targetFolder = null;
  let depth = 0;

  while (currentId && depth < 50) {
    if (visited.has(currentId)) {
      return { authorized: false }; // cycle guard
    }
    visited.add(currentId);
    depth++;

    const folder = await Folder.findById(currentId)
      .select('_id name parentId parentFolder isTrash userId user createdAt updatedAt')
      .lean();

    if (!folder || folder.isTrash === true) {
      return { authorized: false };
    }

    if (!targetFolder) {
      targetFolder = folder;
    }

    chain.unshift({
      _id: String(folder._id),
      name: folder.name,
    });

    const share = await Share.findOne({
      recipientId,
      itemType: 'folder',
      itemId: folder._id,
    }).lean();

    if (share) {
      return {
        authorized: true,
        folder: targetFolder,
        rootShare: share,
        breadcrumbs: chain,
      };
    }

    const parent = folder.parentId || folder.parentFolder || null;
    currentId = parent ? String(parent) : null;
  }

  return { authorized: false };
}

/**
 * Enforces CloudGuard's Zero-Parking policy for public share link creation and access.
 * Returns true only for active evaluation trials or active paid subscriptions with future expiry.
 */
function isOwnerSubscriptionActive(user) {
  if (!user) return false;
  const now = new Date();
  const status = user.subscription?.status;
  if (status === 'past_due' || status === 'expired') {
    return false;
  }
  if (user.plan === 'trial' && user.trialExpiresAt && new Date(user.trialExpiresAt) > now) {
    return true;
  }
  if (status === 'active' && user.subscription?.expiresAt && new Date(user.subscription.expiresAt) > now) {
    return true;
  }
  return false;
}

/**
 * Generates a 1-hour presigned GET URL rewritten to CDN_DOWNLOAD_URL
 * with an HMAC-SHA256 _cgs token for cloudguard-b2-egress authorization.
 */
async function buildShareCdnUrl(file, { download = false } = {}) {
  const bucket = getBucketName();
  if (!file?.s3Key || !bucket) return null;

  const fileName = file.name || file.originalName || 'file';
  const dispositionType = download ? 'attachment' : 'inline';
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: file.s3Key,
    ResponseContentDisposition: `${dispositionType}; filename="${encodeURIComponent(fileName)}"`,
  });

  const signedUrl = await getSignedUrl(s3Client, command, { expiresIn: 3600 });
  const finalUrl = applyCdnToUrl(signedUrl);

  const ownerId = String(file.userId || file.user || '');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const secret = process.env.CDN_EDGE_SECRET || process.env.JWT_SECRET || 'cloudguard_edge_secret';
  const payload = `${ownerId}.${String(file._id)}.${exp}`;
  const hmacHex = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  const cgsToken = `${payload}.${hmacHex}`;

  const separator = finalUrl.includes('?') ? '&' : '?';
  return `${finalUrl}${separator}_cgs=${encodeURIComponent(cgsToken)}`;
}

async function resolveActivePublicShare(token) {
  if (!token || typeof token !== 'string' || !token.trim()) {
    return { errorStatus: 410, error: 'This share link has expired or been revoked.' };
  }

  const now = new Date();
  const link = await ShareLink.findOne({ token: token.trim() });
  if (!link || link.revoked || !link.expiresAt || new Date(link.expiresAt) <= now) {
    return { errorStatus: 410, error: 'This share link has expired or been revoked.' };
  }

  const owner = await User.findById(link.ownerId)
    .select('plan trialExpiresAt subscription')
    .lean();
  if (!isOwnerSubscriptionActive(owner)) {
    return { errorStatus: 410, error: 'This share link has expired or been revoked.' };
  }

  const resourceType = link.resourceType || (link.folderId ? 'folder' : 'file');

  if (resourceType === 'folder') {
    const folder = await Folder.findById(link.folderId).lean();
    if (!folder || folder.isTrash === true) {
      return { errorStatus: 410, error: 'This share link has expired or been revoked.' };
    }

    const folderObjId = new mongoose.Types.ObjectId(String(folder._id));
    const folderStrId = String(folder._id);
    const files = await File.find({
      $or: [
        { folder: folderObjId },
        { folderId: folderObjId },
        { folder: folderStrId },
        { folderId: folderStrId },
      ],
      isTrash: { $ne: true },
      isDeleted: { $ne: true },
      isMalicious: { $ne: true },
      securityStatus: { $nin: ['threat_purged', 'pending_scan'] },
      size: { $gt: 0 },
    })
      .select('_id name originalName size mimeType mimetype s3Key securityStatus userId user createdAt uploadedAt')
      .sort({ createdAt: -1 })
      .lean();

    const safePublicFiles = files.filter((f) => {
      if (f.securityStatus !== 'unverified') return true;
      return !RISKY_PUBLIC_EXEC_REGEX.test(String(f.originalName || f.name || ''));
    });

    return { link, resourceType: 'folder', folder, files: safePublicFiles };
  }

  const file = await File.findById(link.fileId).lean();
  if (
    !file ||
    file.isTrash === true ||
    file.isDeleted === true ||
    file.isMalicious === true ||
    file.securityStatus === 'malicious' ||
    file.securityStatus === 'threat_purged'
  ) {
    return { errorStatus: 410, error: 'This share link has expired or been revoked.' };
  }
  if (file.securityStatus === 'pending_scan') {
    return { errorStatus: 403, error: 'File is still undergoing security inspection.' };
  }
  if (
    file.securityStatus === 'unverified' &&
    RISKY_PUBLIC_EXEC_REGEX.test(String(file.originalName || file.name || ''))
  ) {
    return { errorStatus: 403, error: 'Unverified executable files cannot be shared via public links.' };
  }

  return { link, resourceType: 'file', file };
}

async function buildUnlockedPublicPayload(resolved) {
  const { link, resourceType, file, folder, files } = resolved;

  if (resourceType === 'folder') {
    const safeFiles = (files || []).map((f) => ({
      _id: String(f._id),
      name: f.originalName || f.name || 'Untitled',
      size: Number(f.size) || 0,
      mimeType: f.mimeType || f.mimetype || 'application/octet-stream',
      createdAt: f.createdAt || f.uploadedAt || null,
    }));
    const totalSize = safeFiles.reduce((sum, f) => sum + f.size, 0);

    return {
      success: true,
      requiresPin: false,
      resourceType: 'folder',
      folderName: folder.name,
      name: folder.name,
      files: safeFiles,
      fileCount: safeFiles.length,
      totalSize,
      expiresAt: link.expiresAt,
      allowDownload: Boolean(link.allowDownload),
    };
  }

  const accessUrl = await buildShareCdnUrl(file, { download: false });
  if (!accessUrl) {
    return null;
  }
  const downloadUrl = link.allowDownload ? await buildShareCdnUrl(file, { download: true }) : null;

  return {
    success: true,
    requiresPin: false,
    resourceType: 'file',
    fileName: file.originalName || file.name,
    name: file.originalName || file.name,
    size: Number(file.size) || 0,
    mimeType: file.mimeType || file.mimetype || 'application/octet-stream',
    expiresAt: link.expiresAt,
    allowDownload: Boolean(link.allowDownload),
    accessUrl,
    ...(downloadUrl ? { downloadUrl } : {}),
  };
}

// -------------------------------------------------------------
// 1. POST /api/shares — User-to-user share OR external public ShareLink
// -------------------------------------------------------------
router.post('/', authMiddleware, async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId || !mongoose.Types.ObjectId.isValid(String(rawUserId))) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const body = req.body || {};
    const recipientEmail = body.recipientEmail || body.email;

    // External public ShareLink branch (no recipientEmail supplied)
    if (!recipientEmail) {
      const { fileId, folderId, expiresInHours = 168, pin, allowDownload = true } = body;

      let resourceType = null;
      let targetFile = null;
      let targetFolder = null;

      if (folderId) {
        if (!mongoose.Types.ObjectId.isValid(String(folderId))) {
          return res.status(400).json({ error: 'Valid folderId is required' });
        }
        targetFolder = await Folder.findOne(
          buildTenantQuery(rawUserId, {
            _id: folderId,
            isTrash: { $ne: true },
          })
        )
          .select('_id name')
          .lean();
        if (!targetFolder) {
          return res.status(404).json({ error: 'Folder not found' });
        }
        resourceType = 'folder';
      } else if (fileId) {
        if (!mongoose.Types.ObjectId.isValid(String(fileId))) {
          return res.status(400).json({ error: 'Valid fileId is required' });
        }
        targetFile = await File.findOne(
          buildTenantQuery(rawUserId, {
            _id: fileId,
            isTrash: { $ne: true },
            isDeleted: { $ne: true },
            isMalicious: { $ne: true },
          })
        )
          .select('_id name originalName size mimeType mimetype')
          .lean();
        if (!targetFile) {
          return res.status(404).json({ error: 'File not found' });
        }
        resourceType = 'file';
      } else {
        return res.status(400).json({ error: 'Valid fileId or folderId is required' });
      }

      const owner = await User.findById(rawUserId)
        .select('plan trialExpiresAt subscription')
        .lean();
      if (!isOwnerSubscriptionActive(owner)) {
        return res.status(403).json({
          error: 'An active trial or paid subscription is required to create public share links.',
        });
      }

      const hoursNum = Number(expiresInHours);
      if (!Number.isFinite(hoursNum) || hoursNum <= 0 || hoursNum > 8760) {
        return res.status(400).json({ error: 'expiresInHours must be between 1 and 8760 hours' });
      }

      let pinHash = null;
      let hasPin = false;
      if (pin !== undefined && pin !== null && String(pin).trim() !== '') {
        const trimmedPin = String(pin).trim();
        if (!/^\d{4,6}$/.test(trimmedPin)) {
          return res.status(400).json({ error: 'PIN must be 4 to 6 digits' });
        }
        pinHash = await bcrypt.hash(trimmedPin, 10);
        hasPin = true;
      }

      const token = crypto.randomBytes(12).toString('base64url');
      const expiresAt = new Date(Date.now() + hoursNum * 3600 * 1000);

      const createdLink = await ShareLink.create({
        token,
        ownerId: rawUserId,
        resourceType,
        fileId: targetFile ? targetFile._id : null,
        folderId: targetFolder ? targetFolder._id : null,
        pinHash,
        hasPin,
        allowDownload: Boolean(allowDownload),
        expiresAt,
      });

      const safeShareLink = createdLink.toObject();
      delete safeShareLink.pinHash;

      return res.status(201).json({
        success: true,
        shareLink: safeShareLink,
      });
    }

    const itemType = body.itemType || (body.fileId ? 'file' : body.folderId ? 'folder' : undefined);
    const itemId = body.itemId || body.fileId || body.folderId;

    if (itemType !== 'file' && itemType !== 'folder') {
      return res.status(400).json({ error: 'itemType must be "file" or "folder"' });
    }
    if (!itemId || !mongoose.Types.ObjectId.isValid(String(itemId))) {
      return res.status(400).json({ error: 'Valid itemId is required' });
    }
    if (typeof recipientEmail !== 'string' || !recipientEmail.trim() || !recipientEmail.includes('@')) {
      return res.status(400).json({ error: 'Valid recipientEmail is required' });
    }

    const normalizedEmail = recipientEmail.trim().toLowerCase();

    // Verify ownership and active (non-trashed) status
    const itemQuery = buildTenantQuery(rawUserId, {
      _id: itemId,
      isTrash: { $ne: true },
      ...(itemType === 'file' ? { isDeleted: { $ne: true }, isMalicious: { $ne: true } } : {}),
    });

    const item =
      itemType === 'file'
        ? await File.findOne(itemQuery).select('_id name originalName').lean()
        : await Folder.findOne(itemQuery).select('_id name').lean();

    if (!item) {
      return res.status(404).json({ error: `${itemType === 'file' ? 'File' : 'Folder'} not found` });
    }

    // Look up recipient by email
    const recipient = await User.findOne({ email: normalizedEmail })
      .select('_id name email')
      .lean();

    if (!recipient) {
      return res.status(404).json({ error: 'No CloudGuard account found with that email' });
    }

    if (String(recipient._id) === String(rawUserId)) {
      return res.status(400).json({ error: 'You cannot share an item with yourself' });
    }

    const existing = await Share.findOne({
      ownerId: rawUserId,
      recipientId: recipient._id,
      itemType,
      itemId: item._id,
    }).lean();

    if (existing) {
      return res.status(409).json({ error: 'Already shared with this user' });
    }

    const share = await Share.create({
      ownerId: rawUserId,
      recipientId: recipient._id,
      recipientEmail: recipient.email || normalizedEmail,
      itemType,
      itemId: item._id,
      permission: 'viewer',
    });

    // Non-blocking in-app share notification (no email)
    if (String(recipient._id) !== String(rawUserId)) {
      try {
        let senderName = req.user?.name || req.user?.email || '';
        if (!senderName) {
          const senderUser = await User.findById(rawUserId).select('name email').lean();
          senderName = senderUser?.name || senderUser?.email || 'Someone';
        }
        const itemName =
          item.originalName || item.name || (itemType === 'folder' ? 'Folder' : 'File');
        await Notification.create({
          recipientId: recipient._id,
          senderId: rawUserId,
          senderName,
          type: 'share',
          itemType,
          itemId: item._id,
          itemName,
        });
      } catch (notifyErr) {
        console.warn('[Shares] Failed to create share notification:', notifyErr?.message || notifyErr);
      }
    }

    const populatedShare = await Share.findById(share._id)
      .populate('recipientId', 'name email')
      .lean();

    return res.status(201).json({
      success: true,
      share: populatedShare || share,
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: 'Already shared with this user' });
    }
    console.error('Error creating share:', err);
    return res.status(500).json({ error: 'Failed to create share' });
  }
});

// -------------------------------------------------------------
// 2. GET /api/shares/item/:itemType/:itemId — List recipients for an owned item
// -------------------------------------------------------------
router.get('/item/:itemType/:itemId', authMiddleware, async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId || !mongoose.Types.ObjectId.isValid(String(rawUserId))) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const { itemType, itemId } = req.params;
    if (itemType !== 'file' && itemType !== 'folder') {
      return res.status(400).json({ error: 'Invalid itemType' });
    }
    if (!itemId || !mongoose.Types.ObjectId.isValid(String(itemId))) {
      return res.status(400).json({ error: 'Valid itemId is required' });
    }

    const itemQuery = buildTenantQuery(rawUserId, {
      _id: itemId,
      isTrash: { $ne: true },
    });

    const item =
      itemType === 'file'
        ? await File.findOne(itemQuery).select('_id').lean()
        : await Folder.findOne(itemQuery).select('_id').lean();

    if (!item) {
      return res.status(404).json({ error: 'Item not found' });
    }

    const shares = await Share.find({
      ownerId: rawUserId,
      itemType,
      itemId: item._id,
    })
      .populate('recipientId', 'name email')
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({ shares });
  } catch (err) {
    console.error('Error fetching item shares:', err);
    return res.status(500).json({ error: 'Failed to fetch item shares' });
  }
});

// -------------------------------------------------------------
// 2b. GET /api/shares/{file/:fileId, folder/:folderId, resource/:type/:id}
// -------------------------------------------------------------
async function handleListResourceShareLinks(req, res, type, resourceId) {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId || !mongoose.Types.ObjectId.isValid(String(rawUserId))) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    if (type !== 'file' && type !== 'folder') {
      return res.status(400).json({ error: 'Resource type must be "file" or "folder"' });
    }

    if (!resourceId || !mongoose.Types.ObjectId.isValid(String(resourceId))) {
      return res.status(400).json({ error: `Valid ${type}Id is required` });
    }

    const resource =
      type === 'folder'
        ? await Folder.findOne(buildTenantQuery(rawUserId, { _id: resourceId, isTrash: { $ne: true } }))
            .select('_id')
            .lean()
        : await File.findOne(
            buildTenantQuery(rawUserId, {
              _id: resourceId,
              isTrash: { $ne: true },
              isDeleted: { $ne: true },
            })
          )
            .select('_id')
            .lean();

    if (!resource) {
      return res.status(404).json({ error: `${type === 'folder' ? 'Folder' : 'File'} not found` });
    }

    const linkFilter = {
      ownerId: rawUserId,
      revoked: { $ne: true },
      expiresAt: { $gt: new Date() },
      ...(type === 'folder' ? { folderId: resource._id } : { fileId: resource._id }),
    };

    const shareLinks = await ShareLink.find(linkFilter)
      .select('-pinHash')
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({ success: true, shareLinks });
  } catch (err) {
    console.error('Error fetching public share links:', err);
    return res.status(500).json({ error: 'Failed to load public share links' });
  }
}

router.get('/file/:fileId', authMiddleware, (req, res) =>
  handleListResourceShareLinks(req, res, 'file', req.params.fileId)
);

router.get('/folder/:folderId', authMiddleware, (req, res) =>
  handleListResourceShareLinks(req, res, 'folder', req.params.folderId)
);

router.get('/resource/:type/:id', authMiddleware, (req, res) =>
  handleListResourceShareLinks(req, res, req.params.type, req.params.id)
);

// -------------------------------------------------------------
// 3. DELETE /api/shares/:shareId — Revoke user-to-user Share OR public ShareLink
// -------------------------------------------------------------
router.delete('/:shareId', authMiddleware, async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId || !mongoose.Types.ObjectId.isValid(String(rawUserId))) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const { shareId } = req.params;
    if (!shareId || !mongoose.Types.ObjectId.isValid(String(shareId))) {
      return res.status(400).json({ error: 'Valid shareId is required' });
    }

    const share = await Share.findById(shareId).lean();
    if (share) {
      const isOwner = String(share.ownerId) === String(rawUserId);
      const isRecipient = String(share.recipientId) === String(rawUserId);

      if (!isOwner && !isRecipient) {
        return res.status(403).json({ error: 'Not authorized to remove this share' });
      }

      await Share.deleteOne({ _id: share._id });
      return res.status(200).json({ success: true });
    }

    const shareLink = await ShareLink.findById(shareId);
    if (!shareLink) {
      return res.status(404).json({ error: 'Share record not found' });
    }

    if (String(shareLink.ownerId) !== String(rawUserId)) {
      return res.status(403).json({ error: 'Not authorized to revoke this share link' });
    }

    shareLink.revoked = true;
    await shareLink.save();
    return res.status(200).json({ success: true });
  } catch (err) {
    console.error('Error deleting share:', err);
    return res.status(500).json({ error: 'Failed to remove share' });
  }
});

/**
 * Validates whether a recipient user has an active vault/subscription/trial
 * permitted to view or download incoming "Shared with Me" items.
 * Preserves existing beta accounts (`plan === 'free'`, `subscription.status === 'active'`, `trialExpiresAt === null`).
 */
function checkRecipientShareAccess(user) {
  if (!user) {
    return { allowed: false, status: 401, error: 'Authentication required', code: 'UNAUTHORIZED' };
  }

  const sub = user.subscription || {};
  const now = new Date();

  if (sub.status === 'past_due') {
    return {
      allowed: false,
      status: 403,
      error: 'Your vault is in a read-only grace period. Renew your plan to access Shared with Me.',
      code: 'SUBSCRIPTION_PAST_DUE',
    };
  }

  if (sub.status === 'expired') {
    return {
      allowed: false,
      status: 403,
      error: 'Your subscription has expired. Choose a plan to access Shared with Me.',
      code: 'SUBSCRIPTION_EXPIRED',
    };
  }

  if (
    (user.plan === 'trial' || sub.planId === 'trial') &&
    user.trialExpiresAt &&
    new Date(user.trialExpiresAt) <= now
  ) {
    return {
      allowed: false,
      status: 403,
      error: 'Your 14-day free trial has ended. Choose a plan to access Shared with Me.',
      code: 'TRIAL_EXPIRED',
    };
  }

  if (
    ['tier_50gb', 'tier_100gb', 'tier_200gb'].includes(user.plan) &&
    sub.expiresAt &&
    new Date(sub.expiresAt) <= now
  ) {
    return {
      allowed: false,
      status: 403,
      error: 'Your subscription has expired. Choose a plan to access Shared with Me.',
      code: 'SUBSCRIPTION_EXPIRED',
    };
  }

  return { allowed: true };
}

async function verifyRecipientVaultActive(userId) {
  const user = await User.findById(userId)
    .select('plan trialExpiresAt subscription')
    .lean();
  return checkRecipientShareAccess(user);
}

// -------------------------------------------------------------
// 4. GET /api/shares/with-me — List active items shared with current user
// -------------------------------------------------------------
router.get('/with-me', authMiddleware, async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId || !mongoose.Types.ObjectId.isValid(String(rawUserId))) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const accessGate = await verifyRecipientVaultActive(rawUserId);
    if (!accessGate.allowed) {
      return res.status(accessGate.status).json({ error: accessGate.error, code: accessGate.code });
    }

    const shareDocs = await Share.find({ recipientId: rawUserId })
      .sort({ createdAt: -1 })
      .populate('ownerId', 'name email')
      .lean();

    const fileIds = shareDocs.filter((s) => s.itemType === 'file').map((s) => s.itemId);
    const folderIds = shareDocs.filter((s) => s.itemType === 'folder').map((s) => s.itemId);

    const [activeFiles, activeFolders] = await Promise.all([
      fileIds.length > 0
        ? File.find({
            _id: { $in: fileIds },
            isTrash: { $ne: true },
            isDeleted: { $ne: true },
            isMalicious: { $ne: true },
            securityStatus: { $in: ['clean', 'unverified'] },
          })
            .select('name originalName size mimeType mimetype s3Key thumbnailKey securityStatus uploadedAt createdAt')
            .lean()
        : [],
      folderIds.length > 0
        ? Folder.find({
            _id: { $in: folderIds },
            isTrash: { $ne: true },
          })
            .select('name parentId parentFolder createdAt updatedAt')
            .lean()
        : [],
    ]);

    const fileMap = new Map(activeFiles.map((f) => [String(f._id), f]));
    const folderMap = new Map(activeFolders.map((f) => [String(f._id), f]));

    const folders = [];
    const rawFiles = [];

    for (const share of shareDocs) {
      const sharedBy = share.ownerId
        ? { name: share.ownerId.name || 'CloudGuard User', email: share.ownerId.email || '' }
        : { name: 'CloudGuard User', email: '' };

      if (share.itemType === 'folder') {
        const folder = folderMap.get(String(share.itemId));
        if (folder) {
          folders.push({
            ...folder,
            _id: String(folder._id),
            shareId: String(share._id),
            sharedBy,
            sharedAt: share.createdAt,
            permission: share.permission || 'viewer',
          });
        }
      } else if (share.itemType === 'file') {
        const file = fileMap.get(String(share.itemId));
        if (file) {
          rawFiles.push({
            ...file,
            _id: String(file._id),
            id: String(file._id),
            name: file.name || file.originalName,
            shareId: String(share._id),
            sharedBy,
            sharedAt: share.createdAt,
            permission: share.permission || 'viewer',
          });
        }
      }
    }

    const files = await Promise.all(
      rawFiles.map(async (f) => ({
        ...f,
        thumbnailUrl: f.thumbnailKey ? await signDirectThumbnailUrl(f.thumbnailKey) : null,
        previewUrl: await signDirectPdfPreviewUrl(f),
      }))
    );

    return res.status(200).json({ folders, files });
  } catch (err) {
    console.error('Error fetching shared-with-me items:', err);
    return res.status(500).json({ error: 'Failed to load shared items' });
  }
});

// -------------------------------------------------------------
// 5. GET /api/shares/folder/:folderId/contents — Browse shared folder subtree
// -------------------------------------------------------------
router.get('/folder/:folderId/contents', authMiddleware, async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId || !mongoose.Types.ObjectId.isValid(String(rawUserId))) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const { folderId } = req.params;
    if (!folderId || !mongoose.Types.ObjectId.isValid(String(folderId))) {
      return res.status(400).json({ error: 'Valid folderId is required' });
    }

    const accessGate = await verifyRecipientVaultActive(rawUserId);
    if (!accessGate.allowed) {
      return res.status(accessGate.status).json({ error: accessGate.error, code: accessGate.code });
    }

    const access = await verifySharedFolderAccess(folderId, rawUserId);
    if (!access.authorized) {
      return res.status(403).json({ error: 'Access denied to shared folder' });
    }

    const targetObjId = new mongoose.Types.ObjectId(String(folderId));
    const targetStrId = String(folderId);

    const [childFolders, childFilesRaw] = await Promise.all([
      Folder.find({
        $or: [{ parentId: targetObjId }, { parentFolder: targetObjId }],
        isTrash: { $ne: true },
      })
        .select('name parentId parentFolder createdAt updatedAt')
        .sort({ name: 1 })
        .lean(),
      File.find({
        $or: [
          { folder: targetObjId },
          { folderId: targetObjId },
          { folder: targetStrId },
          { folderId: targetStrId },
        ],
        isTrash: { $ne: true },
        isDeleted: { $ne: true },
        isMalicious: { $ne: true },
        securityStatus: { $in: ['clean', 'unverified'] },
      })
        .select('name originalName size mimeType mimetype s3Key thumbnailKey securityStatus uploadedAt createdAt')
        .sort({ uploadedAt: -1, createdAt: -1 })
        .lean(),
    ]);

    const folders = childFolders.map((f) => ({
      ...f,
      _id: String(f._id),
    }));

    const files = await Promise.all(
      childFilesRaw.map(async (f) => ({
        ...f,
        _id: String(f._id),
        id: String(f._id),
        name: f.name || f.originalName,
        thumbnailUrl: f.thumbnailKey ? await signDirectThumbnailUrl(f.thumbnailKey, 3600) : null,
        previewUrl: await signDirectPdfPreviewUrl(f),
      }))
    );

    return res.status(200).json({
      folder: {
        ...access.folder,
        _id: String(access.folder._id),
      },
      folders,
      files,
      breadcrumbs: access.breadcrumbs,
    });
  } catch (err) {
    console.error('Error loading shared folder contents:', err);
    return res.status(500).json({ error: 'Failed to load shared folder contents' });
  }
});

// -------------------------------------------------------------
// 5b. GET /api/shares/by-me — Outbound shares grouped by item
// -------------------------------------------------------------
router.get('/by-me', authMiddleware, async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId || !mongoose.Types.ObjectId.isValid(String(rawUserId))) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const shareDocs = await Share.find({ ownerId: rawUserId })
      .sort({ createdAt: -1 })
      .populate('recipientId', 'name email')
      .lean();

    if (shareDocs.length === 0) {
      return res.status(200).json({ items: [], sharedItemIds: [] });
    }

    const fileIds = shareDocs.filter((s) => s.itemType === 'file').map((s) => s.itemId);
    const folderIds = shareDocs.filter((s) => s.itemType === 'folder').map((s) => s.itemId);

    const [ownedFiles, ownedFolders] = await Promise.all([
      fileIds.length > 0
        ? File.find(
            buildTenantQuery(rawUserId, {
              _id: { $in: fileIds },
              isTrash: { $ne: true },
              isDeleted: { $ne: true },
              isMalicious: { $ne: true },
              securityStatus: { $in: ['clean', 'unverified'] },
            })
          )
            .select('name originalName size mimeType mimetype thumbnailKey createdAt uploadedAt updatedAt')
            .lean()
        : [],
      folderIds.length > 0
        ? Folder.find(
            buildTenantQuery(rawUserId, {
              _id: { $in: folderIds },
              isTrash: { $ne: true },
            })
          )
            .select('name createdAt updatedAt')
            .lean()
        : [],
    ]);

    const filesWithThumbs = await Promise.all(
      ownedFiles.map(async (f) => ({
        ...f,
        thumbnailUrl: f.thumbnailKey ? await signDirectThumbnailUrl(f.thumbnailKey, 3600) : null,
      }))
    );

    const fileMap = new Map(filesWithThumbs.map((f) => [String(f._id), f]));
    const folderMap = new Map(ownedFolders.map((f) => [String(f._id), f]));
    const groupedMap = new Map();

    for (const share of shareDocs) {
      const idStr = String(share.itemId);
      const itemDoc = share.itemType === 'file' ? fileMap.get(idStr) : folderMap.get(idStr);
      if (!itemDoc) continue; // Ignore shares for trashed or deleted items

      const groupKey = `${share.itemType}:${idStr}`;
      if (!groupedMap.has(groupKey)) {
        groupedMap.set(groupKey, {
          itemType: share.itemType,
          item:
            share.itemType === 'file'
              ? {
                  _id: String(itemDoc._id),
                  name: itemDoc.originalName || itemDoc.name,
                  size: itemDoc.size || 0,
                  mimeType: itemDoc.mimeType || itemDoc.mimetype || '',
                  thumbnailUrl: itemDoc.thumbnailUrl || null,
                  updatedAt: itemDoc.updatedAt || itemDoc.uploadedAt || itemDoc.createdAt,
                  createdAt: itemDoc.createdAt || itemDoc.uploadedAt,
                }
              : {
                  _id: String(itemDoc._id),
                  name: itemDoc.name,
                  updatedAt: itemDoc.updatedAt || itemDoc.createdAt,
                  createdAt: itemDoc.createdAt,
                },
          recipients: [],
          latestSharedAt: share.createdAt,
        });
      }

      const entry = groupedMap.get(groupKey);
      entry.recipients.push({
        shareId: String(share._id),
        recipientId: share.recipientId?._id ? String(share.recipientId._id) : String(share.recipientId),
        name: share.recipientId?.name || share.recipientEmail,
        email: share.recipientId?.email || share.recipientEmail,
        permission: share.permission || 'viewer',
        sharedAt: share.createdAt,
      });

      if (share.createdAt && new Date(share.createdAt) > new Date(entry.latestSharedAt)) {
        entry.latestSharedAt = share.createdAt;
      }
    }

    const items = Array.from(groupedMap.values());
    const sharedItemIds = items.map((entry) => String(entry.item._id));

    return res.status(200).json({ items, sharedItemIds });
  } catch (err) {
    console.error('Error fetching outbound shares:', err);
    return res.status(500).json({ error: 'Failed to load outbound shares' });
  }
});

// -------------------------------------------------------------
// 6. GET /api/shares/file/:fileId/access — Direct B2 signed URL for shared file
// -------------------------------------------------------------
router.get('/file/:fileId/access', authMiddleware, async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId || !mongoose.Types.ObjectId.isValid(String(rawUserId))) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const { fileId } = req.params;
    if (!fileId || !mongoose.Types.ObjectId.isValid(String(fileId))) {
      return res.status(400).json({ error: 'Valid fileId is required' });
    }

    const accessGate = await verifyRecipientVaultActive(rawUserId);
    if (!accessGate.allowed) {
      return res.status(accessGate.status).json({ error: accessGate.error, code: accessGate.code });
    }

    const file = await File.findById(fileId).lean();
    if (
      !file ||
      file.isTrash === true ||
      file.isDeleted === true ||
      file.isMalicious === true ||
      file.securityStatus === 'malicious' ||
      file.securityStatus === 'threat_purged'
    ) {
      return res.status(404).json({ error: 'Shared file not found' });
    }

    // Check direct share first, then shared ancestor folder
    let authorized = false;
    const directShare = await Share.findOne({
      recipientId: rawUserId,
      itemType: 'file',
      itemId: file._id,
    }).lean();

    if (directShare) {
      authorized = true;
    } else {
      const parentFolderId = file.folderId || file.folder || null;
      if (parentFolderId) {
        const folderAccess = await verifySharedFolderAccess(parentFolderId, rawUserId);
        authorized = folderAccess.authorized;
      }
    }

    if (!authorized) {
      return res.status(403).json({ error: 'Access denied to shared file' });
    }

    if (!file.s3Key) {
      return res.status(400).json({ error: 'File storage key missing' });
    }

    const bucket = getBucketName();
    const isDownload = req.query.download === 'true';
    const fileName = file.originalName || file.name || 'file';
    const disposition = isDownload
      ? `attachment; filename="${encodeURIComponent(fileName)}"`
      : `inline; filename="${encodeURIComponent(fileName)}"`;

    // Direct Backblaze B2 S3 URL (300s expiry, no CDN_DOWNLOAD_URL rewrite to preserve cg_vault_session tenant isolation)
    const command = new GetObjectCommand({
      Bucket: bucket,
      Key: file.s3Key,
      ResponseContentDisposition: disposition,
    });

    const url = await getSignedUrl(s3Client, command, { expiresIn: 300 });
    const thumbnailUrl = file.thumbnailKey ? await signDirectThumbnailUrl(file.thumbnailKey) : null;

    return res.status(200).json({
      url,
      file: {
        ...file,
        _id: String(file._id),
        thumbnailUrl,
      },
    });
  } catch (err) {
    console.error('Error generating shared file access URL:', err);
    return res.status(500).json({ error: 'Failed to generate access URL for shared file' });
  }
});

// -------------------------------------------------------------
// 7. GET /api/shares/folder/:folderId/download-manifest — Recursive read-only download manifest
// -------------------------------------------------------------
router.get('/folder/:folderId/download-manifest', authMiddleware, async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId || !mongoose.Types.ObjectId.isValid(String(rawUserId))) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const { folderId } = req.params;
    if (!folderId || !mongoose.Types.ObjectId.isValid(String(folderId))) {
      return res.status(400).json({ error: 'Valid folderId is required' });
    }

    const rootFolder = await Folder.findOne({
      _id: folderId,
      isTrash: { $ne: true },
    })
      .select('_id name parentId parentFolder userId user isTrash')
      .lean();

    if (!rootFolder) {
      return res.status(404).json({ error: 'Shared folder not found' });
    }

    const isOwner =
      (rootFolder.userId && String(rootFolder.userId) === String(rawUserId)) ||
      (rootFolder.user && String(rootFolder.user) === String(rawUserId));

    if (!isOwner) {
      const accessGate = await verifyRecipientVaultActive(rawUserId);
      if (!accessGate.allowed) {
        return res.status(accessGate.status).json({ error: accessGate.error, code: accessGate.code });
      }
      const access = await verifySharedFolderAccess(folderId, rawUserId);
      if (!access.authorized) {
        return res.status(403).json({ error: 'Access denied to shared folder' });
      }
    }

    const sanitizeArchiveSegment = (name, fallback = 'item') =>
      String(name || fallback)
        .replace(/[\\/:*?"<>|]/g, '_')
        .trim() || fallback;

    const rootSafeName = sanitizeArchiveSegment(rootFolder.name, 'Shared_Folder');
    const rootObjId = new mongoose.Types.ObjectId(String(rootFolder._id));
    const visitedFolderIds = new Set([String(rootFolder._id)]);
    const folderPathMap = new Map([[String(rootFolder._id), rootSafeName]]);
    const allFolderIds = [rootObjId];

    // BFS recursive descendant traversal with cycle and trash guards
    let frontier = [rootObjId];
    let depth = 0;
    while (frontier.length > 0 && depth < 100) {
      depth++;
      const frontierStrings = frontier.map((id) => String(id));
      const childFolders = await Folder.find({
        $or: [
          { parentId: { $in: frontier } },
          { parentFolder: { $in: frontier } },
          { parentId: { $in: frontierStrings } },
          { parentFolder: { $in: frontierStrings } },
        ],
        isTrash: { $ne: true },
      })
        .select('_id name parentId parentFolder')
        .sort({ name: 1 })
        .lean();

      const nextFrontier = [];
      for (const child of childFolders) {
        const childIdStr = String(child._id);
        if (visitedFolderIds.has(childIdStr)) continue;
        visitedFolderIds.add(childIdStr);

        const parentIdStr = String(child.parentId || child.parentFolder || '');
        const parentPath = folderPathMap.get(parentIdStr) || rootSafeName;
        const childPath = `${parentPath}/${sanitizeArchiveSegment(child.name, 'Folder')}`;

        folderPathMap.set(childIdStr, childPath);
        const childObjId = new mongoose.Types.ObjectId(childIdStr);
        allFolderIds.push(childObjId);
        nextFrontier.push(childObjId);
      }
      frontier = nextFrontier;
    }

    const allFolderIdStrings = allFolderIds.map((id) => String(id));
    const rawFiles = await File.find({
      $or: [
        { folder: { $in: allFolderIds } },
        { folderId: { $in: allFolderIds } },
        { folder: { $in: allFolderIdStrings } },
        { folderId: { $in: allFolderIdStrings } },
      ],
      isTrash: { $ne: true },
      isDeleted: { $ne: true },
      isMalicious: { $ne: true },
      securityStatus: { $ne: 'threat_purged' },
    })
      .select('_id name originalName size mimeType mimetype s3Key key folder folderId')
      .sort({ name: 1 })
      .lean();

    const bucket = getBucketName();
    if (!bucket) {
      return res.status(500).json({ error: 'Storage bucket not configured' });
    }

    const usedPaths = new Set();
    let totalBytes = 0;

    const files = (
      await Promise.all(
        rawFiles.map(async (file) => {
          const storageKey = file.s3Key || file.key;
          if (!storageKey) return null;

          const fileName = sanitizeArchiveSegment(file.originalName || file.name, 'file');
          const folderKey = String(file.folderId || file.folder || rootFolder._id);
          const baseFolderPath = folderPathMap.get(folderKey) || rootSafeName;

          let archivePath = `${baseFolderPath}/${fileName}`;
          if (usedPaths.has(archivePath)) {
            const dotIdx = fileName.lastIndexOf('.');
            const stem = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
            const ext = dotIdx > 0 ? fileName.slice(dotIdx) : '';
            let counter = 1;
            while (usedPaths.has(`${baseFolderPath}/${stem} (${counter})${ext}`)) {
              counter++;
            }
            archivePath = `${baseFolderPath}/${stem} (${counter})${ext}`;
          }
          usedPaths.add(archivePath);

          // Direct Backblaze B2 S3 presigned attachment URL (never expose s3Key or rewrite to CDN_DOWNLOAD_URL)
          const command = new GetObjectCommand({
            Bucket: bucket,
            Key: storageKey,
            ResponseContentDisposition: `attachment; filename="${encodeURIComponent(fileName)}"`,
          });
          const downloadUrl = await getSignedUrl(s3Client, command, { expiresIn: 300 });
          const size = Number(file.size) || 0;
          totalBytes += size;

          return {
            _id: String(file._id),
            name: file.originalName || file.name || fileName,
            archivePath,
            size,
            mimeType: file.mimeType || file.mimetype || 'application/octet-stream',
            downloadUrl,
          };
        })
      )
    ).filter(Boolean);

    return res.status(200).json({
      success: true,
      folderName: rootFolder.name,
      totalFiles: files.length,
      totalBytes,
      files,
    });
  } catch (err) {
    console.error('Error generating shared folder download manifest:', err);
    return res.status(500).json({ error: 'Failed to prepare folder download manifest' });
  }
});

// -------------------------------------------------------------
// 8. PUBLIC SHARE LINK ENDPOINTS (No JWT Required)
// -------------------------------------------------------------
const PIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_PIN_ATTEMPTS = 5;
const pinAttemptStore = new Map();

function getPinAttemptKey(req) {
  const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
  const token = String(req.params?.token || '').trim();
  return `${clientIp}:${token}`;
}

function isPinRateLimited(key) {
  const entry = pinAttemptStore.get(key);
  if (!entry) return false;
  const cutoff = Date.now() - PIN_WINDOW_MS;
  const recent = entry.filter((ts) => ts > cutoff);
  if (recent.length === 0) {
    pinAttemptStore.delete(key);
    return false;
  }
  if (recent.length !== entry.length) {
    pinAttemptStore.set(key, recent);
  }
  return recent.length >= MAX_PIN_ATTEMPTS;
}

function recordFailedPinAttempt(key) {
  const now = Date.now();
  const cutoff = now - PIN_WINDOW_MS;
  const recent = (pinAttemptStore.get(key) || []).filter((ts) => ts > cutoff);
  recent.push(now);
  if (pinAttemptStore.size > 5000) {
    const oldestKey = pinAttemptStore.keys().next().value;
    if (oldestKey) pinAttemptStore.delete(oldestKey);
  }
  pinAttemptStore.set(key, recent);
}

function clearPinAttempts(key) {
  pinAttemptStore.delete(key);
}

router.get('/public/:token', async (req, res) => {
  try {
    const resolved = await resolveActivePublicShare(req.params.token);
    if (resolved.errorStatus) {
      return res.status(resolved.errorStatus).json({ error: resolved.error });
    }

    const { link, resourceType, file, files } = resolved;

    if (link.hasPin) {
      if (resourceType === 'folder') {
        const totalSize = (files || []).reduce((sum, f) => sum + (Number(f.size) || 0), 0);
        return res.status(200).json({
          success: true,
          requiresPin: true,
          resourceType: 'folder',
          name: 'Protected Shared Folder',
          folderName: 'Protected Shared Folder',
          fileCount: (files || []).length,
          totalSize,
          expiresAt: link.expiresAt,
          allowDownload: Boolean(link.allowDownload),
        });
      }

      return res.status(200).json({
        success: true,
        requiresPin: true,
        resourceType: 'file',
        name: 'Protected Shared File',
        fileName: 'Protected Shared File',
        size: Number(file.size) || 0,
        mimeType: file.mimeType || file.mimetype || 'application/octet-stream',
        expiresAt: link.expiresAt,
        allowDownload: Boolean(link.allowDownload),
      });
    }

    const payload = await buildUnlockedPublicPayload(resolved);
    if (!payload) {
      return res.status(500).json({ error: 'File storage configuration unavailable' });
    }

    await ShareLink.updateOne({ _id: link._id }, { $inc: { views: 1 } });
    return res.status(200).json(payload);
  } catch (err) {
    console.error('Error resolving public share link:', err);
    return res.status(500).json({ error: 'Failed to load shared resource' });
  }
});

router.post('/public/:token/unlock', async (req, res) => {
  try {
    const rateKey = getPinAttemptKey(req);
    if (isPinRateLimited(rateKey)) {
      return res.status(429).json({
        error: 'Too many incorrect PIN attempts. Try again in 15 minutes.',
      });
    }

    const resolved = await resolveActivePublicShare(req.params.token);
    if (resolved.errorStatus) {
      return res.status(resolved.errorStatus).json({ error: resolved.error });
    }

    const { link } = resolved;
    if (link.hasPin) {
      const providedPin = String(req.body?.pin || '').trim();
      const pinMatches = link.pinHash && providedPin ? await bcrypt.compare(providedPin, link.pinHash) : false;
      if (!pinMatches) {
        recordFailedPinAttempt(rateKey);
        return res.status(401).json({ error: 'Incorrect PIN' });
      }
      clearPinAttempts(rateKey);
    }

    const payload = await buildUnlockedPublicPayload(resolved);
    if (!payload) {
      return res.status(500).json({ error: 'File storage configuration unavailable' });
    }

    await ShareLink.updateOne({ _id: link._id }, { $inc: { views: 1 } });
    return res.status(200).json(payload);
  } catch (err) {
    console.error('Error unlocking public share link:', err);
    return res.status(500).json({ error: 'Failed to unlock shared resource' });
  }
});

router.post('/public/:token/file/:fileId/access', async (req, res) => {
  try {
    const rateKey = getPinAttemptKey(req);
    if (isPinRateLimited(rateKey)) {
      return res.status(429).json({
        error: 'Too many incorrect PIN attempts. Try again in 15 minutes.',
      });
    }

    const resolved = await resolveActivePublicShare(req.params.token);
    if (resolved.errorStatus) {
      return res.status(resolved.errorStatus).json({ error: resolved.error });
    }

    const { link, resourceType, files } = resolved;
    if (resourceType !== 'folder') {
      return res.status(400).json({ error: 'Target share link is not a folder share' });
    }

    if (link.hasPin) {
      const providedPin = String(req.body?.pin || '').trim();
      const pinMatches = link.pinHash && providedPin ? await bcrypt.compare(providedPin, link.pinHash) : false;
      if (!pinMatches) {
        recordFailedPinAttempt(rateKey);
        return res.status(401).json({ error: 'Incorrect PIN' });
      }
      clearPinAttempts(rateKey);
    }

    const mode = req.body?.mode === 'attachment' ? 'attachment' : 'inline';
    if (mode === 'attachment' && !link.allowDownload) {
      return res.status(403).json({ error: 'Downloads are disabled for this share link.' });
    }

    const { fileId } = req.params;
    const targetFile = (files || []).find((f) => String(f._id) === String(fileId));
    if (!targetFile) {
      return res.status(404).json({ error: 'File not found in shared folder' });
    }

    const url = await buildShareCdnUrl(targetFile, { download: mode === 'attachment' });
    if (!url) {
      return res.status(500).json({ error: 'File storage configuration unavailable' });
    }

    return res.status(200).json({ success: true, url });
  } catch (err) {
    console.error('Error accessing file in public shared folder:', err);
    return res.status(500).json({ error: 'Failed to generate file access URL' });
  }
});

router.checkRecipientShareAccess = checkRecipientShareAccess;
module.exports = router;
