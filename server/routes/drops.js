const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const axios = require('axios');
const mongoose = require('mongoose');
const { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const DropRequest = require('../models/DropRequest');
const File = require('../models/File');
const Folder = require('../models/Folder');
const User = require('../models/User');
const authMiddleware = require('../middleware/auth');
const { buildTenantQuery } = require('../utils/tenantQuery');
const { permanentlyDeleteS3Keys } = require('../utils/s3Delete');
const { validateVaultItemName } = require('../middleware/sanitize');

const MAX_PUBLIC_DROP_BYTES = 500 * 1024 * 1024; // 500 MB single-PUT cap
const MAX_AI_SCAN_BYTES = 512 * 1024 * 1024;

const PIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_PIN_ATTEMPTS = 5;
const pinAttemptStore = new Map();

const TICKET_WINDOW_MS = 15 * 60 * 1000;
const MAX_TICKET_ATTEMPTS = 30;
const ticketAttemptStore = new Map();

const ANTIGRAVITY_HASH_WHITELIST = new Set(
  [
    '9b0c8e42758f48c426a39c1919281322381a77d7e526d5b7be7cdb63e1d2873a',
    'df765a8ae84a673ae9e8c8e60eca8e7e839351029c58803a107b8f010ce7b736',
    process.env.ANTIGRAVITY_SHA256?.toLowerCase().trim(),
  ].filter(Boolean)
);

const IMAGE_EXTENSIONS_REGEX = /\.(jpe?g|png|webp|gif|bmp|svg|avif|heic|heif|tiff?|ico)$/i;
const IMAGE_MIME_REGEX = /^image\//i;
const VIDEO_EXTENSIONS_REGEX = /\.(mp4|webm|mov|mkv|m4v|avi)$/i;
const VIDEO_MIME_REGEX = /^video\//i;
const RISKY_EXEC_REGEX = /\.(exe|dll|msi|bat|cmd|ps1|vbs|jar|scr|apk|sh|com|pif|hta)$/i;
const EXTENSION_TO_MIME = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  ico: 'image/x-icon',
};

function inferImageMimeType(fileName, currentMime) {
  if (currentMime && IMAGE_MIME_REGEX.test(currentMime)) {
    return currentMime;
  }
  if (!fileName || !IMAGE_EXTENSIONS_REGEX.test(fileName)) {
    return currentMime || 'application/octet-stream';
  }
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  return EXTENSION_TO_MIME[ext] || currentMime || 'application/octet-stream';
}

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

function getClientIp(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function checkSlidingWindow(store, key, windowMs, maxAttempts) {
  const entry = store.get(key);
  if (!entry) return false;
  const cutoff = Date.now() - windowMs;
  const recent = entry.filter((ts) => ts > cutoff);
  if (recent.length === 0) {
    store.delete(key);
    return false;
  }
  if (recent.length !== entry.length) {
    store.set(key, recent);
  }
  return recent.length >= maxAttempts;
}

function recordSlidingWindowHit(store, key, windowMs) {
  const now = Date.now();
  const cutoff = now - windowMs;
  const recent = (store.get(key) || []).filter((ts) => ts > cutoff);
  recent.push(now);
  if (store.size > 5000) {
    const oldestKey = store.keys().next().value;
    if (oldestKey) store.delete(oldestKey);
  }
  store.set(key, recent);
}

async function checkMalwareBazaarNode(sha256) {
  if (!sha256 || sha256.length !== 64) return { isMalicious: false };
  try {
    const params = new URLSearchParams();
    params.append('query', 'get_info');
    params.append('hash', sha256);

    const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
    const authKey = (process.env.MALWAREBAZAAR_AUTH_KEY || '').trim();
    if (authKey) {
      headers['Auth-Key'] = authKey;
    }

    const res = await axios.post('https://mb-api.abuse.ch/api/v1/', params, {
      headers,
      timeout: 5000,
    });

    if (res.data && res.data.query_status === 'ok') {
      return {
        isMalicious: true,
        threat: res.data.data?.[0]?.signature || 'Known Malware Sample (MalwareBazaar)',
      };
    }
  } catch (err) {
    console.warn('[Drops MalwareBazaar] Lookup notice:', err.message);
  }
  return { isMalicious: false };
}

async function resolveActiveDrop(token) {
  if (!token || typeof token !== 'string' || !token.trim()) {
    return {
      errorStatus: 410,
      error: 'This file request link has expired, reached its limit, or been revoked.',
    };
  }

  const now = new Date();
  const drop = await DropRequest.findOne({ token: token.trim() });
  if (
    !drop ||
    drop.revoked ||
    !drop.expiresAt ||
    new Date(drop.expiresAt) <= now ||
    drop.receivedCount >= drop.maxFiles
  ) {
    return {
      errorStatus: 410,
      error: 'This file request link has expired, reached its limit, or been revoked.',
    };
  }

  const owner = await User.findById(drop.ownerId)
    .select('plan trialExpiresAt subscription storageUsed storageLimit')
    .lean();
  if (!isOwnerSubscriptionActive(owner)) {
    return {
      errorStatus: 410,
      error: 'This file request link has expired, reached its limit, or been revoked.',
    };
  }

  if (drop.folderId) {
    const targetFolder = await Folder.findOne(
      buildTenantQuery(drop.ownerId, { _id: drop.folderId, isTrash: { $ne: true } })
    )
      .select('_id name')
      .lean();
    if (!targetFolder) {
      return {
        errorStatus: 410,
        error: 'This file request link has expired, reached its limit, or been revoked.',
      };
    }
  }

  return { drop, owner };
}

async function verifyDropPinIfRequired(req, drop) {
  if (!drop.hasPin) return { ok: true };
  const pinKey = `${getClientIp(req)}:${String(req.params?.token || '').trim()}`;
  if (checkSlidingWindow(pinAttemptStore, pinKey, PIN_WINDOW_MS, MAX_PIN_ATTEMPTS)) {
    return {
      ok: false,
      status: 429,
      error: 'Too many incorrect PIN attempts. Try again in 15 minutes.',
    };
  }

  const providedPin = String(req.body?.pin || '').trim();
  const matches = drop.pinHash && providedPin ? await bcrypt.compare(providedPin, drop.pinHash) : false;
  if (!matches) {
    recordSlidingWindowHit(pinAttemptStore, pinKey, PIN_WINDOW_MS);
    return {
      ok: false,
      status: 401,
      error: 'Incorrect PIN',
    };
  }

  pinAttemptStore.delete(pinKey);
  return { ok: true };
}

// -------------------------------------------------------------
// 1. AUTHENTICATED OWNER ENDPOINTS
// -------------------------------------------------------------
router.post('/', authMiddleware, async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId || !mongoose.Types.ObjectId.isValid(String(rawUserId))) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const owner = await User.findById(rawUserId)
      .select('plan trialExpiresAt subscription')
      .lean();
    if (!isOwnerSubscriptionActive(owner)) {
      return res.status(403).json({
        error: 'An active trial or paid subscription is required to create file request links.',
      });
    }

    const {
      folderId = null,
      title,
      description,
      expiresInHours = 168,
      pin,
      maxFiles = 50,
    } = req.body || {};

    let resolvedFolderId = null;
    if (folderId && folderId !== 'null' && folderId !== 'undefined' && folderId !== '') {
      if (!mongoose.Types.ObjectId.isValid(String(folderId))) {
        return res.status(400).json({ error: 'Valid folderId is required' });
      }
      const folder = await Folder.findOne(
        buildTenantQuery(rawUserId, { _id: folderId, isTrash: { $ne: true } })
      )
        .select('_id name')
        .lean();
      if (!folder) {
        return res.status(404).json({ error: 'Target folder not found' });
      }
      resolvedFolderId = folder._id;
    }

    const hoursNum = Number(expiresInHours);
    if (!Number.isFinite(hoursNum) || hoursNum <= 0 || hoursNum > 8760) {
      return res.status(400).json({ error: 'expiresInHours must be between 1 and 8760 hours' });
    }

    const maxFilesNum = Math.round(Number(maxFiles));
    if (!Number.isFinite(maxFilesNum) || maxFilesNum < 1 || maxFilesNum > 200) {
      return res.status(400).json({ error: 'maxFiles must be between 1 and 200' });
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

    const cleanTitle =
      typeof title === 'string' && title.trim() ? title.trim().slice(0, 120) : 'File Request';
    const cleanDescription =
      typeof description === 'string' ? description.trim().slice(0, 300) : '';

    const token = crypto.randomBytes(12).toString('base64url');
    const expiresAt = new Date(Date.now() + hoursNum * 3600 * 1000);

    const createdDrop = await DropRequest.create({
      token,
      ownerId: rawUserId,
      folderId: resolvedFolderId,
      title: cleanTitle,
      description: cleanDescription,
      pinHash,
      hasPin,
      maxFiles: maxFilesNum,
      expiresAt,
    });

    const safeDrop = createdDrop.toObject();
    delete safeDrop.pinHash;

    return res.status(201).json({
      success: true,
      dropRequest: safeDrop,
    });
  } catch (err) {
    console.error('Error creating file request link:', err);
    return res.status(500).json({ error: 'Failed to create file request link' });
  }
});

router.get('/', authMiddleware, async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId || !mongoose.Types.ObjectId.isValid(String(rawUserId))) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const drops = await DropRequest.find({
      ownerId: rawUserId,
      revoked: { $ne: true },
      expiresAt: { $gt: new Date() },
    })
      .select('-pinHash')
      .sort({ createdAt: -1 })
      .lean();

    const folderIds = Array.from(
      new Set(drops.map((d) => (d.folderId ? String(d.folderId) : null)).filter(Boolean))
    );

    const folderDocs =
      folderIds.length > 0
        ? await Folder.find({ _id: { $in: folderIds }, isTrash: { $ne: true } })
            .select('_id name')
            .lean()
        : [];
    const folderMap = new Map(folderDocs.map((f) => [String(f._id), f.name]));

    const dropRequests = drops.map((d) => ({
      ...d,
      folderName: d.folderId ? folderMap.get(String(d.folderId)) || 'Folder' : 'Home',
    }));

    return res.status(200).json({ success: true, dropRequests });
  } catch (err) {
    console.error('Error listing file requests:', err);
    return res.status(500).json({ error: 'Failed to load file requests' });
  }
});

router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId || !mongoose.Types.ObjectId.isValid(String(rawUserId))) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(String(id))) {
      return res.status(400).json({ error: 'Valid drop request ID is required' });
    }

    const drop = await DropRequest.findById(id);
    if (!drop) {
      return res.status(404).json({ error: 'File request not found' });
    }

    if (String(drop.ownerId) !== String(rawUserId)) {
      return res.status(403).json({ error: 'Not authorized to revoke this file request' });
    }

    drop.revoked = true;
    await drop.save();

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error('Error revoking file request:', err);
    return res.status(500).json({ error: 'Failed to revoke file request' });
  }
});

// -------------------------------------------------------------
// 2. PUBLIC SENDER ENDPOINTS (No JWT Required)
// -------------------------------------------------------------
router.get('/public/:token', async (req, res) => {
  try {
    const resolved = await resolveActiveDrop(req.params.token);
    if (resolved.errorStatus) {
      return res.status(resolved.errorStatus).json({ error: resolved.error });
    }

    const { drop } = resolved;
    if (drop.hasPin) {
      return res.status(200).json({
        success: true,
        requiresPin: true,
        title: 'Protected File Request',
        expiresAt: drop.expiresAt,
      });
    }

    return res.status(200).json({
      success: true,
      requiresPin: false,
      title: drop.title,
      description: drop.description,
      expiresAt: drop.expiresAt,
      remainingSlots: Math.max(0, drop.maxFiles - drop.receivedCount),
    });
  } catch (err) {
    console.error('Error loading public file request:', err);
    return res.status(500).json({ error: 'Failed to load file request' });
  }
});

router.post('/public/:token/unlock', async (req, res) => {
  try {
    const pinKey = `${getClientIp(req)}:${String(req.params?.token || '').trim()}`;
    if (checkSlidingWindow(pinAttemptStore, pinKey, PIN_WINDOW_MS, MAX_PIN_ATTEMPTS)) {
      return res.status(429).json({
        error: 'Too many incorrect PIN attempts. Try again in 15 minutes.',
      });
    }

    const resolved = await resolveActiveDrop(req.params.token);
    if (resolved.errorStatus) {
      return res.status(resolved.errorStatus).json({ error: resolved.error });
    }

    const { drop } = resolved;
    const pinCheck = await verifyDropPinIfRequired(req, drop);
    if (!pinCheck.ok) {
      return res.status(pinCheck.status).json({ error: pinCheck.error });
    }

    return res.status(200).json({
      success: true,
      title: drop.title,
      description: drop.description,
      expiresAt: drop.expiresAt,
      remainingSlots: Math.max(0, drop.maxFiles - drop.receivedCount),
    });
  } catch (err) {
    console.error('Error unlocking public file request:', err);
    return res.status(500).json({ error: 'Failed to unlock file request' });
  }
});

router.post('/public/:token/presigned-url', async (req, res) => {
  try {
    const spamKey = getClientIp(req);
    if (checkSlidingWindow(ticketAttemptStore, spamKey, TICKET_WINDOW_MS, MAX_TICKET_ATTEMPTS)) {
      return res.status(429).json({
        error: 'Too many uploads from this connection. Please wait a few minutes.',
      });
    }
    recordSlidingWindowHit(ticketAttemptStore, spamKey, TICKET_WINDOW_MS);

    const resolved = await resolveActiveDrop(req.params.token);
    if (resolved.errorStatus) {
      return res.status(resolved.errorStatus).json({ error: resolved.error });
    }

    const { drop, owner } = resolved;
    const pinCheck = await verifyDropPinIfRequired(req, drop);
    if (!pinCheck.ok) {
      return res.status(pinCheck.status).json({ error: pinCheck.error });
    }

    const rawFileName = req.body?.fileName || req.body?.name || req.body?.originalName;
    const normalizedRawName = typeof rawFileName === 'string' ? rawFileName.replace(/:/g, '-') : rawFileName;
    const nameVal = validateVaultItemName(normalizedRawName);
    if (!nameVal.valid) {
      return res.status(400).json({ error: nameVal.error });
    }
    const fileName = nameVal.sanitized;

    const parsedSize = Number(req.body?.fileSize ?? req.body?.size);
    if (!Number.isFinite(parsedSize) || parsedSize <= 0) {
      return res.status(400).json({ error: 'Valid non-zero file size is required' });
    }
    if (parsedSize > MAX_PUBLIC_DROP_BYTES) {
      return res.status(400).json({ error: 'File exceeds the 500 MB limit for file request uploads.' });
    }

    const storageLimit = owner.storageLimit || 5368709120;
    if ((owner.storageUsed || 0) + parsedSize > storageLimit) {
      return res.status(403).json({ error: 'Recipient vault storage limit reached.' });
    }

    const mimeType = inferImageMimeType(
      fileName,
      req.body?.mimeType || req.body?.contentType || 'application/octet-stream'
    );
    const sanitized = String(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const s3Key = `uploads/${drop.ownerId}/${Date.now()}-${sanitized}`;

    const newFile = await File.create({
      name: fileName,
      originalName: fileName,
      sanitizedName: sanitized,
      diskName: sanitized,
      size: parsedSize,
      mimeType,
      mimetype: mimeType,
      s3Key,
      userId: drop.ownerId,
      user: drop.ownerId,
      folder: drop.folderId || null,
      folderId: drop.folderId || null,
      isTrash: false,
      isDeleted: false,
      isMalicious: false,
      securityStatus: 'pending_scan',
      uploadedAt: new Date(),
      createdAt: new Date(),
    });

    const bucket = getBucketName();
    const presignedUrl = await getSignedUrl(
      s3Client,
      new PutObjectCommand({
        Bucket: bucket,
        Key: s3Key,
        ContentType: mimeType,
      }),
      { expiresIn: 900 }
    );

    const isMediaForThumb =
      IMAGE_MIME_REGEX.test(mimeType) ||
      IMAGE_EXTENSIONS_REGEX.test(fileName) ||
      VIDEO_MIME_REGEX.test(mimeType) ||
      VIDEO_EXTENSIONS_REGEX.test(fileName);

    let thumbnailKey = null;
    let thumbnailUploadUrl = null;
    if (isMediaForThumb) {
      const randomSuffix = crypto.randomBytes(6).toString('hex');
      thumbnailKey = `thumbnails/${drop.ownerId}/${Date.now()}-${randomSuffix}.webp`;
      thumbnailUploadUrl = await getSignedUrl(
        s3Client,
        new PutObjectCommand({
          Bucket: bucket,
          Key: thumbnailKey,
          ContentType: 'image/webp',
        }),
        { expiresIn: 900 }
      );
    }

    return res.status(200).json({
      presignedUrl,
      fileId: newFile._id,
      s3Key,
      ...(thumbnailKey && thumbnailUploadUrl ? { thumbnailKey, thumbnailUploadUrl } : {}),
    });
  } catch (err) {
    console.error('Error generating public drop presigned URL:', err);
    return res.status(500).json({ error: 'Failed to prepare file upload' });
  }
});

router.post('/public/:token/finalize-upload', async (req, res) => {
  try {
    const resolved = await resolveActiveDrop(req.params.token);
    if (resolved.errorStatus) {
      return res.status(resolved.errorStatus).json({ error: resolved.error });
    }

    const { drop } = resolved;
    const pinCheck = await verifyDropPinIfRequired(req, drop);
    if (!pinCheck.ok) {
      return res.status(pinCheck.status).json({ error: pinCheck.error });
    }

    const { fileId, sha256, thumbnailKey } = req.body || {};
    if (!fileId || !mongoose.Types.ObjectId.isValid(String(fileId))) {
      return res.status(400).json({ error: 'Valid fileId is required' });
    }

    const expectedThumbPrefix = `thumbnails/${String(drop.ownerId)}/`;
    let safeThumbnailKey = null;
    if (typeof thumbnailKey === 'string' && thumbnailKey.trim()) {
      const trimmedThumbKey = thumbnailKey.trim();
      if (
        trimmedThumbKey.includes('..') ||
        trimmedThumbKey.includes('\\') ||
        !trimmedThumbKey.startsWith(expectedThumbPrefix) ||
        !trimmedThumbKey.endsWith('.webp') ||
        !/^thumbnails\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+\.webp$/.test(trimmedThumbKey)
      ) {
        return res.status(400).json({ error: 'Invalid thumbnailKey' });
      }
      safeThumbnailKey = trimmedThumbKey;
    }

    const file = await File.findOne(buildTenantQuery(drop.ownerId, { _id: fileId }));
    if (!file) {
      if (safeThumbnailKey) {
        try {
          await permanentlyDeleteS3Keys([safeThumbnailKey], drop.ownerId);
        } catch {}
      }
      return res.status(404).json({ error: 'File record not found' });
    }

    if (['clean', 'unverified'].includes(file.securityStatus) && !file.isMalicious) {
      return res.status(200).json({ success: true, isMalicious: false });
    }

    const bucket = getBucketName();
    let actualBytes;
    try {
      const headResult = await s3Client.send(
        new HeadObjectCommand({
          Bucket: bucket,
          Key: file.s3Key,
        })
      );
      actualBytes = headResult.ContentLength;
    } catch (headErr) {
      console.error('[Drop HeadObject Error]:', headErr.message || headErr);
      if (safeThumbnailKey) {
        try {
          await permanentlyDeleteS3Keys([safeThumbnailKey], drop.ownerId);
        } catch {}
      }
      return res.status(400).json({ error: 'Uploaded object not found in storage.' });
    }

    if (actualBytes === undefined || actualBytes === null || actualBytes <= 0 || actualBytes > MAX_PUBLIC_DROP_BYTES) {
      try {
        await permanentlyDeleteS3Keys([file.s3Key, safeThumbnailKey].filter(Boolean), drop.ownerId);
      } catch {}
      await File.deleteOne({ _id: file._id });
      return res.status(400).json({
        error: actualBytes > MAX_PUBLIC_DROP_BYTES
          ? 'Uploaded file exceeds the 500 MB limit.'
          : 'Uploaded file is empty (0 bytes).',
      });
    }

    file.size = actualBytes;
    const normalizedHash = typeof sha256 === 'string' && sha256.trim() ? sha256.toLowerCase().trim() : '';
    if (normalizedHash) {
      file.sha256 = normalizedHash;
    }

    let isMalicious = false;
    let threatReason = '';
    let scanTimedOut = false;
    const lowerName = (file.name || '').toLowerCase();

    if (!(normalizedHash && ANTIGRAVITY_HASH_WHITELIST.has(normalizedHash))) {
      // 1. Signature pattern check
      if (
        lowerName.includes('eicar') ||
        lowerName.includes('test virus') ||
        lowerName === 'nfs13.exe' ||
        lowerName.includes('preactivated') ||
        (lowerName.includes('idm') &&
          (lowerName.includes('crack') || lowerName.includes('patch') || lowerName.includes('repack'))) ||
        lowerName.includes('trojan')
      ) {
        isMalicious = true;
        threatReason = 'Known malicious signature pattern';
      }

      // 2. MalwareBazaar hash lookup
      if (!isMalicious && normalizedHash) {
        const mbCheck = await checkMalwareBazaarNode(normalizedHash);
        if (mbCheck.isMalicious) {
          isMalicious = true;
          threatReason = mbCheck.threat;
        }
      }

      // 3. EICAR 1 KB content check
      if (!isMalicious && actualBytes > 0) {
        try {
          const s3Obj = await s3Client.send(
            new GetObjectCommand({
              Bucket: bucket,
              Key: file.s3Key,
              ...(actualBytes > 1024 ? { Range: 'bytes=0-1023' } : {}),
            })
          );
          const chunks = [];
          for await (const chunk of s3Obj.Body) {
            chunks.push(chunk);
          }
          const sampleText = Buffer.concat(chunks).toString('utf8');
          const EICAR_STANDARD_STRING =
            'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
          if (
            sampleText.includes(EICAR_STANDARD_STRING) ||
            sampleText.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE')
          ) {
            isMalicious = true;
            threatReason = 'EICAR test signature';
          }
        } catch (eicarErr) {
          console.warn('[Drop EICAR Check Notice]:', eicarErr.message);
        }
      }

      // 4. AI service deep scan
      if (!isMalicious && actualBytes <= MAX_AI_SCAN_BYTES) {
        const aiBase = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000';
        const scanUrl = aiBase.endsWith('/scan') ? aiBase : `${aiBase}/scan`;
        const scanPayload = {
          s3Key: file.s3Key,
          fileName: file.name,
          fileSize: actualBytes,
          sha256: normalizedHash || undefined,
          fileKey: file.s3Key,
          filename: file.name,
        };

        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const scanRes = await axios.post(scanUrl, scanPayload, { timeout: 20000 });
            if (scanRes.data && (scanRes.data.isMalicious || scanRes.data.status === 'malicious')) {
              isMalicious = true;
              threatReason = scanRes.data.reason || 'AI heuristic threat detected';
            }
            break;
          } catch (scanErr) {
            const code = scanErr?.code;
            const status = scanErr?.response?.status;
            const isTransient = Boolean(
              code === 'ECONNRESET' ||
                code === 'ETIMEDOUT' ||
                code === 'ECONNABORTED' ||
                status === 502 ||
                status === 503 ||
                status === 504
            );
            if (attempt === 0 && isTransient) {
              await new Promise((r) => setTimeout(r, 500));
              continue;
            }
            scanTimedOut = true;
            console.warn('[Drop AI Scanner Notice]:', scanErr.message);
            break;
          }
        }
      }
    }

    if (isMalicious) {
      console.log(`[Drop Threat Blocked] Purging ${file.s3Key} (${threatReason})`);
      try {
        await permanentlyDeleteS3Keys([file.s3Key, safeThumbnailKey].filter(Boolean), drop.ownerId);
      } catch (delErr) {
        console.error('[Drop B2 Delete Error]:', delErr.message);
      }

      file.isMalicious = true;
      file.securityStatus = 'threat_purged';
      file.status = 'malicious';
      file.size = 0;
      await file.save();

      return res.status(200).json({
        success: false,
        isMalicious: true,
        message: 'Security threat blocked and deleted.',
      });
    }

    const targetSecurityStatus = scanTimedOut && RISKY_EXEC_REGEX.test(lowerName) ? 'unverified' : 'clean';

    const claimedFile = await File.findOneAndUpdate(
      buildTenantQuery(drop.ownerId, { _id: file._id, securityStatus: 'pending_scan' }),
      {
        $set: {
          securityStatus: targetSecurityStatus,
          isMalicious: false,
          status: 'safe',
          size: actualBytes,
          ...(normalizedHash ? { sha256: normalizedHash } : {}),
          ...(safeThumbnailKey ? { thumbnailKey: safeThumbnailKey } : {}),
        },
      },
      { new: true }
    );

    if (claimedFile) {
      const updatedUser = await User.findOneAndUpdate(
        {
          _id: drop.ownerId,
          $expr: {
            $lte: [
              { $add: [{ $ifNull: ['$storageUsed', 0] }, claimedFile.size] },
              { $ifNull: ['$storageLimit', 0] },
            ],
          },
        },
        { $inc: { storageUsed: claimedFile.size } },
        { new: true }
      );

      if (!updatedUser) {
        try {
          await permanentlyDeleteS3Keys(
            [claimedFile.s3Key, claimedFile.thumbnailKey].filter(Boolean),
            drop.ownerId
          );
        } catch {}
        await File.deleteOne({ _id: claimedFile._id });
        return res.status(403).json({ error: 'Recipient vault storage quota exceeded.' });
      }

      const newUsed = updatedUser.storageUsed || 0;
      await User.updateOne(
        { _id: drop.ownerId },
        {
          $max: {
            peakStorageBytes: newUsed,
            'subscription.peakStorageBytes': newUsed,
          },
        }
      );

      const claimedDrop = await DropRequest.findOneAndUpdate(
        {
          _id: drop._id,
          revoked: { $ne: true },
          $expr: {
            $or: [
              { $lte: [{ $ifNull: ['$maxFiles', 0] }, 0] },
              { $lt: [{ $ifNull: ['$receivedCount', 0] }, '$maxFiles'] },
            ],
          },
        },
        {
          $inc: {
            receivedCount: 1,
            receivedBytes: claimedFile.size,
          },
        },
        { new: true }
      );

      if (!claimedDrop) {
        await User.updateOne(
          { _id: drop.ownerId },
          { $inc: { storageUsed: -claimedFile.size } }
        );
        try {
          await permanentlyDeleteS3Keys(
            [claimedFile.s3Key, claimedFile.thumbnailKey].filter(Boolean),
            drop.ownerId
          );
        } catch {}
        await File.deleteOne({ _id: claimedFile._id });
        return res.status(410).json({ error: 'Upload limit reached for this request link.' });
      }
    }

    return res.status(200).json({
      success: true,
      isMalicious: false,
    });
  } catch (err) {
    console.error('Error finalizing public drop upload:', err);
    return res.status(500).json({ error: 'Failed to finalize file upload' });
  }
});

module.exports = router;
