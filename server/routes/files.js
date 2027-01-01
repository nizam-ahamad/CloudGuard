const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const axios = require('axios');
const mongoose = require('mongoose');
const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListObjectVersionsCommand,
  HeadObjectCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
  ListMultipartUploadsCommand,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const User = require('../models/User');
const File = require('../models/File');
const Folder = require('../models/Folder');
const Share = require('../models/Share');
const { checkRecipientShareAccess } = require('./shares');
const { buildTenantQuery } = require('../utils/tenantQuery');
const { permanentlyDeleteS3Keys, purgeAllVersionsUnderPrefix } = require('../utils/s3Delete');
const { applyCdnToUrl } = require('../utils/cdnHelper');
const { attachVaultEdgeCookie, formatCdnDownloadUrl } = require('../utils/edgeAuth');
const { validateVaultItemName } = require('../middleware/sanitize');

// In-memory cache for presigned preview/access URLs (4-minute TTL safe within 300s presigned expiry)
// Key: `${file._id}:${file.s3Key}` -> Value: { url: string, expiresAt: number }
const accessUrlCache = new Map();
const ACCESS_CACHE_TTL_MS = 240 * 1000; // 4 minutes

const escapeRegex = (string) => string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const IMAGE_EXTENSIONS_REGEX = /\.(jpe?g|png|webp|gif|bmp|svg|avif|heic|heif|tiff?|ico)$/i;
const IMAGE_MIME_REGEX = /^image\//i;
const RISKY_EXEC_REGEX = /\.(exe|dll|msi|bat|cmd|ps1|vbs|js|jar|scr|apk|sh|iso|img|com|pif|hta)$/i;

async function reserveUserStorageQuota(targetUserId, bytesToAdd) {
  const addBytes = Math.max(0, Number(bytesToAdd) || 0);
  const updatedUser = await User.findOneAndUpdate(
    {
      _id: targetUserId,
      $expr: {
        $lte: [
          { $add: [{ $ifNull: ['$storageUsed', 0] }, addBytes] },
          { $ifNull: ['$storageLimit', 5368709120] },
        ],
      },
    },
    { $inc: { storageUsed: addBytes } },
    { new: true }
  );

  if (updatedUser) {
    const newStorageUsed = updatedUser.storageUsed || 0;
    await User.findByIdAndUpdate(targetUserId, {
      $max: {
        peakStorageBytes: newStorageUsed,
        'subscription.peakStorageBytes': newStorageUsed,
      },
    });
  }
  return updatedUser;
}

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

async function attachSignedThumbnailUrl(fileDoc, req, rawUserId, bucket) {
  if (!fileDoc) return fileDoc;
  const plain = typeof fileDoc.toObject === 'function' ? fileDoc.toObject() : { ...fileDoc };
  if (plain.thumbnailKey && bucket) {
    try {
      const thumbUrl = await getSignedUrl(
        s3Client,
        new GetObjectCommand({
          Bucket: bucket,
          Key: plain.thumbnailKey,
        }),
        { expiresIn: 300 }
      );
      plain.thumbnailUrl = formatCdnDownloadUrl(thumbUrl, req, rawUserId);
    } catch (e) {
      console.warn(`Failed to sign thumbnail URL for ${plain.name}:`, e.message);
      plain.thumbnailUrl = null;
    }
  } else {
    plain.thumbnailUrl = plain.thumbnailUrl || null;
  }
  return plain;
}

// Verified SHA-256 hash signatures for Antigravity executables
const ANTIGRAVITY_HASH_WHITELIST = new Set([
  '9b0c8e42758f48c426a39c1919281322381a77d7e526d5b7be7cdb63e1d2873a', // Antigravity.exe
  'df765a8ae84a673ae9e8c8e60eca8e7e839351029c58803a107b8f010ce7b736', // Antigravity IDE.exe
  process.env.ANTIGRAVITY_SHA256?.toLowerCase().trim(),
].filter(Boolean));

// Canonical 68-byte EICAR test file SHA-256 (offline fallback when external APIs fail or time out)
const KNOWN_TEST_THREAT_SHA256 = new Set([
  '275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f',
]);

// Ensure S3Client is configured with credentials and region
const s3Client = new S3Client({
  region: process.env.AWS_REGION || 'eu-central-003',
  ...(process.env.AWS_ENDPOINT ? { endpoint: process.env.AWS_ENDPOINT } : {}),
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

// Auth Middleware for modular files route
const authMiddleware = require('../middleware/auth');

// Strict sanitization helper: converts input into verified non-null ObjectIds
function toValidObjectIds(rawIds) {
  return (Array.isArray(rawIds) ? rawIds : [rawIds])
    .filter((id) => id && mongoose.Types.ObjectId.isValid(String(id)))
    .map((id) => new mongoose.Types.ObjectId(String(id)));
}

// Single-Query BFS Descendant Lookup:
// Fetches the user's folders in 1 lean query and traverses in-memory via Set + queue
async function getDescendantFolderIds(folderId, userMatch, includeTrash = false) {
  if (!folderId || !mongoose.Types.ObjectId.isValid(String(folderId))) return [];
  const targetIdStr = String(folderId);

  const folderQuery = { ...userMatch };
  if (!includeTrash) {
    folderQuery.isTrash = { $ne: true };
  }

  // Lean single DB query for user folders
  const allUserFolders = await Folder.find(folderQuery)
    .select('_id parentId parentFolder')
    .lean();

  // In-memory adjacency map: parentId -> [childId]
  const parentToChildren = new Map();
  for (const f of allUserFolders) {
    const parent = f.parentId || f.parentFolder;
    if (parent) {
      const pStr = String(parent);
      if (!parentToChildren.has(pStr)) {
        parentToChildren.set(pStr, []);
      }
      parentToChildren.get(pStr).push(f._id);
    }
  }

  // BFS traversal using queue and visited set
  const visited = new Set([targetIdStr]);
  const queue = [targetIdStr];
  const allDescendants = [];

  while (queue.length > 0) {
    const currentId = queue.shift();
    const children = parentToChildren.get(currentId) || [];
    for (const childId of children) {
      const childIdStr = String(childId);
      if (!visited.has(childIdStr)) {
        visited.add(childIdStr);
        allDescendants.push(childId);
        queue.push(childIdStr);
      }
    }
  }

  return allDescendants;
}

// Active purge timer registry: Map<string, NodeJS.Timeout>
const activePurgeTimers = new Map();

/**
 * Safely cancels a running deletion timer if the user restores the file/folder
 */
const cancelPurgeTimer = (id) => {
  const idStr = String(id);
  if (activePurgeTimers.has(idStr)) {
    clearTimeout(activePurgeTimers.get(idStr));
    activePurgeTimers.delete(idStr);
  }
};

// 1. Single File Purge Scheduler
const scheduleFilePurge = (fileId, rawUserId, delayMs = 12000) => {
  if (!fileId || !mongoose.Types.ObjectId.isValid(String(fileId))) return;
  const fileIdStr = String(fileId);
  cancelPurgeTimer(fileIdStr);

  const purgeScheduledAt = Date.now();

  const timer = setTimeout(async () => {
    activePurgeTimers.delete(fileIdStr);
    try {
      const userMatch = { $or: [{ userId: rawUserId }, { user: rawUserId }] };
      const file = await File.findOne({ _id: fileId, isTrash: true, ...userMatch });
      if (!file) return;

      // Timestamp Guard: If the file was restored and re-deleted later, abort this stale timer
      if (file.trashedAt && new Date(file.trashedAt).getTime() > purgeScheduledAt) {
        return;
      }

      const bucket = process.env.AWS_S3_BUCKET || process.env.AWS_BUCKET_NAME || 'cloudguard-vault-b2';
      const userPrefix = `uploads/${String(rawUserId)}/`;
      const thumbPrefix = `thumbnails/${String(rawUserId)}/`;
      const rawKeys = [file.s3Key, file.thumbnailKey].filter(Boolean);
      const keysToPurge = rawKeys.filter((k) => k.startsWith(userPrefix) || k.startsWith(thumbPrefix));

      if (keysToPurge.length > 0) {
        await permanentlyDeleteS3Keys(s3Client, bucket, keysToPurge, rawUserId).catch((e) => console.warn(`[S3 Purge Warning] ${e.message}`));
      }

      await File.deleteOne({ _id: file._id, ...userMatch });
      await Share.deleteMany({ itemType: 'file', itemId: file._id });
      console.log(`[Auto-Purge] Un-restored file "${file.name}" permanently deleted from S3 & DB.`);
    } catch (err) {
      console.error('[Deferred File Purge Error]:', err);
    }
  }, delayMs);

  activePurgeTimers.set(fileIdStr, timer);
};

// 2. Batch Purge Scheduler
const scheduleBatchPurge = (fileIds = [], folderIds = [], rawUserId, delayMs = 12000) => {
  const validFileIds = toValidObjectIds(fileIds);
  const validFolderIds = toValidObjectIds(folderIds);

  if (validFileIds.length === 0 && validFolderIds.length === 0) return;

  const batchKey = `batch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const purgeScheduledAt = Date.now();

  // Register individual keys so restore-batch can cancel them
  validFileIds.forEach((id) => cancelPurgeTimer(id));
  validFolderIds.forEach((id) => cancelPurgeTimer(id));

  const timer = setTimeout(async () => {
    activePurgeTimers.delete(batchKey);
    validFileIds.forEach((id) => activePurgeTimers.delete(String(id)));
    validFolderIds.forEach((id) => activePurgeTimers.delete(String(id)));

    try {
      const userMatch = { $or: [{ userId: rawUserId }, { user: rawUserId }] };
      const bucket = process.env.AWS_S3_BUCKET || process.env.AWS_BUCKET_NAME || 'cloudguard-vault-b2';
      const userPrefix = `uploads/${String(rawUserId)}/`;
      const thumbPrefix = `thumbnails/${String(rawUserId)}/`;

      // Purge un-restored files
      if (validFileIds.length > 0) {
        const trashedFiles = await File.find({
          _id: { $in: validFileIds },
          isTrash: true,
          ...userMatch,
        });

        // Only purge files whose trashedAt is not newer than this timer
        const validToPurge = trashedFiles.filter(
          (f) => !f.trashedAt || new Date(f.trashedAt).getTime() <= purgeScheduledAt
        );

        const keys = [];
        validToPurge.forEach((f) => {
          if (f.s3Key && (f.s3Key.startsWith(userPrefix) || f.s3Key.startsWith(thumbPrefix))) keys.push(f.s3Key);
          if (f.thumbnailKey && (f.thumbnailKey.startsWith(userPrefix) || f.thumbnailKey.startsWith(thumbPrefix))) keys.push(f.thumbnailKey);
        });

        if (keys.length > 0) {
          await permanentlyDeleteS3Keys(s3Client, bucket, keys, rawUserId).catch((e) => console.warn(`[S3 Batch Purge Warning] ${e.message}`));
        }

        if (validToPurge.length > 0) {
          const purgedFileIds = validToPurge.map((f) => f._id);
          await File.deleteMany({
            _id: { $in: purgedFileIds },
            ...userMatch,
          });
          await Share.deleteMany({ itemType: 'file', itemId: { $in: purgedFileIds } });
        }
      }

      // Purge un-restored folders & children
      if (validFolderIds.length > 0) {
        const trashedFolders = await Folder.find({
          _id: { $in: validFolderIds },
          isTrash: true,
          ...userMatch,
        });

        const validFolders = trashedFolders.filter(
          (f) => !f.trashedAt || new Date(f.trashedAt).getTime() <= purgeScheduledAt
        );

        if (validFolders.length > 0) {
          const allFolderObjectIds = toValidObjectIds(validFolders.map((f) => f._id));
          for (const f of validFolders) {
            const desc = await getDescendantFolderIds(f._id, userMatch);
            allFolderObjectIds.push(...desc);
          }

          const uniqueFolderObjectIds = toValidObjectIds(allFolderObjectIds);
          if (uniqueFolderObjectIds.length > 0) {
            const uniqueFolderStringIds = uniqueFolderObjectIds.map((id) => String(id));

            const childFiles = await File.find({
              $and: [
                userMatch,
                {
                  $or: [
                    { folder: { $in: uniqueFolderObjectIds } },
                    { folderId: { $in: uniqueFolderObjectIds } },
                    { folder: { $in: uniqueFolderStringIds } },
                    { folderId: { $in: uniqueFolderStringIds } },
                  ],
                },
                { isTrash: true },
              ],
            });

            const childKeys = [];
            childFiles.forEach((cf) => {
              if (cf.s3Key && (cf.s3Key.startsWith(userPrefix) || cf.s3Key.startsWith(thumbPrefix))) childKeys.push(cf.s3Key);
              if (cf.thumbnailKey && (cf.thumbnailKey.startsWith(userPrefix) || cf.thumbnailKey.startsWith(thumbPrefix))) childKeys.push(cf.thumbnailKey);
            });

            if (childKeys.length > 0) {
              await permanentlyDeleteS3Keys(s3Client, bucket, childKeys, rawUserId).catch((e) => console.warn(`[S3 Folder Child Purge Warning] ${e.message}`));
            }

            await File.deleteMany({
              $and: [
                userMatch,
                {
                  $or: [
                    { folder: { $in: uniqueFolderObjectIds } },
                    { folderId: { $in: uniqueFolderObjectIds } },
                    { folder: { $in: uniqueFolderStringIds } },
                    { folderId: { $in: uniqueFolderStringIds } },
                  ],
                },
              ],
            });
            if (childFiles.length > 0) {
              await Share.deleteMany({ itemType: 'file', itemId: { $in: childFiles.map((cf) => cf._id) } });
            }

            await Folder.deleteMany({ _id: { $in: uniqueFolderObjectIds }, ...userMatch });
            await Share.deleteMany({ itemType: 'folder', itemId: { $in: uniqueFolderObjectIds } });
          }
        }
      }
    } catch (err) {
      console.error('[Deferred Batch Purge Error]:', err);
    }
  }, delayMs);

  activePurgeTimers.set(batchKey, timer);
  validFileIds.forEach((id) => activePurgeTimers.set(String(id), timer));
  validFolderIds.forEach((id) => activePurgeTimers.set(String(id), timer));
};

// Helper for direct Node-level MalwareBazaar check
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
    console.warn('[Node MalwareBazaar] Lookup notice:', err.message);
  }
  return { isMalicious: false };
}

const MAX_ZIP_PROXY_BYTES = 500 * 1024 * 1024; // 500 MB hard cap for zero-RAM CORS pipe fallback

function resolveS3FileKey(file) {
  let targetKey = file?.s3Key || file?.key;
  if (!targetKey && file?.location) {
    try {
      const urlObj = new URL(file.location);
      targetKey = decodeURIComponent(urlObj.pathname.substring(1).replace(/\+/g, '%20'));
    } catch (e) {}
  }
  return targetKey || null;
}

/**
 * Resolves a non-trashed file for either its owner or an active shared recipient
 * (direct file share or inherited ancestor folder share), enforcing recipient subscription gating.
 */
async function resolveAccessibleFileForUser(rawUserId, fileId) {
  const userIdObj = mongoose.Types.ObjectId.isValid(rawUserId)
    ? new mongoose.Types.ObjectId(rawUserId)
    : rawUserId;

  // Match either user or userId to resolve 404 on existing test files
  let file = await File.findOne({
    _id: fileId,
    isTrash: { $ne: true },
    $or: [
      { userId: userIdObj },
      { user: userIdObj },
      { userId: String(rawUserId) },
      { user: String(rawUserId) },
    ],
  }).lean();

  let isSharedRecipientAccess = false;
  if (!file && mongoose.Types.ObjectId.isValid(String(fileId))) {
    const candidate = await File.findOne({
      _id: fileId,
      isTrash: { $ne: true },
      isDeleted: { $ne: true },
    }).lean();

    if (candidate) {
      const directShare = await Share.findOne({
        recipientId: rawUserId,
        itemType: 'file',
        itemId: candidate._id,
      }).lean();

      if (directShare) {
        file = candidate;
        isSharedRecipientAccess = true;
      } else {
        // Walk up ancestor folders to verify active inherited folder share
        let currentFolderId = candidate.folderId || candidate.folder || null;
        const visited = new Set();
        let depth = 0;
        while (currentFolderId && depth < 50) {
          const folderIdStr = String(currentFolderId);
          if (visited.has(folderIdStr) || !mongoose.Types.ObjectId.isValid(folderIdStr)) break;
          visited.add(folderIdStr);
          depth++;

          const folder = await Folder.findById(folderIdStr)
            .select('_id parentId parentFolder isTrash')
            .lean();
          if (!folder || folder.isTrash === true) break;

          const folderShare = await Share.findOne({
            recipientId: rawUserId,
            itemType: 'folder',
            itemId: folder._id,
          }).lean();

          if (folderShare) {
            file = candidate;
            isSharedRecipientAccess = true;
            break;
          }
          currentFolderId = folder.parentId || folder.parentFolder || null;
        }
      }
    }
  }

  if (!file) {
    return { file: null, isSharedRecipientAccess: false, accessGateError: null };
  }

  if (isSharedRecipientAccess) {
    const recipientUser = await User.findById(rawUserId)
      .select('plan trialExpiresAt subscription')
      .lean();
    const accessGate = checkRecipientShareAccess(recipientUser);
    if (!accessGate.allowed) {
      return {
        file: null,
        isSharedRecipientAccess: true,
        accessGateError: { status: accessGate.status, error: accessGate.error, code: accessGate.code },
      };
    }
  }

  return { file, isSharedRecipientAccess, accessGateError: null };
}

// -------------------------------------------------------------
// 0. SMART STORAGE CLEANER (Exact Duplicates & Largest Files)
// -------------------------------------------------------------
router.get('/cleaner', authMiddleware, async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const activeFileMatch = buildTenantQuery(rawUserId, {
      isTrash: { $ne: true },
      isDeleted: { $ne: true },
      size: { $gt: 0 },
      securityStatus: { $in: ['clean', 'unverified'] },
    });

    const [activeFiles, userFolders] = await Promise.all([
      File.find(activeFileMatch)
        .select('_id name originalName size mimeType mimetype folder folderId sha256 createdAt uploadedAt s3Key thumbnailKey')
        .lean(),
      Folder.find(buildTenantQuery(rawUserId, { isTrash: { $ne: true } }))
        .select('_id name parentId parentFolder')
        .lean(),
    ]);

    const folderMap = new Map();
    for (const fol of userFolders) {
      folderMap.set(String(fol._id), fol);
    }

    const resolveFolderInfo = (fileDoc) => {
      const fId = fileDoc?.folder || fileDoc?.folderId;
      if (!fId) return { folderName: 'Home', folderPath: 'Home' };

      const first = folderMap.get(String(fId));
      if (!first) return { folderName: 'Home', folderPath: 'Home' };

      const parts = [];
      const visited = new Set();
      let curr = first;
      let depth = 0;
      while (curr && depth < 50) {
        const idStr = String(curr._id);
        if (visited.has(idStr)) break;
        visited.add(idStr);
        parts.unshift(curr.name || 'Folder');
        const nextParent = curr.parentId || curr.parentFolder;
        curr = nextParent ? folderMap.get(String(nextParent)) : null;
        depth += 1;
      }

      return {
        folderName: first.name || 'Home',
        folderPath: parts.length > 0 ? parts.join(' > ') : 'Home',
      };
    };

    const getCreatedTimestamp = (doc) => {
      const t = new Date(doc?.createdAt || doc?.uploadedAt || 0).getTime();
      return Number.isFinite(t) ? t : 0;
    };

    const sortOldestFirst = (a, b) => {
      const diff = getCreatedTimestamp(a) - getCreatedTimestamp(b);
      if (diff !== 0) return diff;
      return String(a._id).localeCompare(String(b._id));
    };

    const buildDuplicateGroup = (items, matchType, { sha256 = null, normalizedName = null } = {}) => {
      const sortedItems = [...items].sort(sortOldestFirst);
      const copies = sortedItems.map((copy, idx) => {
        const { folderName, folderPath } = resolveFolderInfo(copy);
        return {
          _id: copy._id,
          name: copy.originalName || copy.name || 'Untitled',
          originalName: copy.originalName || copy.name || 'Untitled',
          size: Number(copy.size) || 0,
          sha256: copy.sha256 || null,
          mimeType: copy.mimeType || copy.mimetype || 'application/octet-stream',
          folderId: copy.folder || copy.folderId || null,
          folderName,
          folderPath,
          uploadedAt: copy.uploadedAt || copy.createdAt || null,
          keep: idx === 0,
        };
      });

      const size = Number(sortedItems[0]?.size) || 0;
      const count = sortedItems.length;
      const reclaimableBytes = Math.max(0, count - 1) * size;

      return {
        matchType,
        sha256,
        normalizedName,
        size,
        count,
        reclaimableBytes,
        fileName: copies[0]?.originalName || copies[0]?.name || 'Untitled',
        copies,
      };
    };

    const groupedFileIds = new Set();
    const duplicateGroups = [];

    // Pass 1: Exact Content Hash + Byte Size (catches renamed duplicates while preventing >50 MB prefix collisions)
    const shaBuckets = new Map();
    for (const fileDoc of activeFiles) {
      if (typeof fileDoc.sha256 === 'string' && fileDoc.sha256.trim()) {
        const hashKey = fileDoc.sha256.trim().toLowerCase();
        const compositeKey = `${hashKey}::${Number(fileDoc.size)}`;
        if (!shaBuckets.has(compositeKey)) {
          shaBuckets.set(compositeKey, []);
        }
        shaBuckets.get(compositeKey).push(fileDoc);
      }
    }

    for (const [compositeKey, bucketItems] of shaBuckets.entries()) {
      if (bucketItems.length >= 2) {
        const hashKey = compositeKey.split('::')[0];
        for (const item of bucketItems) {
          groupedFileIds.add(String(item._id));
        }
        duplicateGroups.push(
          buildDuplicateGroup(bucketItems, 'sha256', { sha256: hashKey })
        );
      }
    }

    // Pass 2: Exact Name + Byte Size fallback (catches unhashed or mixed-hash identical files)
    const nameSizeBuckets = new Map();
    for (const fileDoc of activeFiles) {
      if (groupedFileIds.has(String(fileDoc._id))) continue;
      const normalizedName = String(fileDoc.name || '').trim().toLowerCase();
      const byteSize = Number(fileDoc.size) || 0;
      if (!normalizedName || byteSize <= 0) continue;

      const key = `${normalizedName}::${byteSize}`;
      if (!nameSizeBuckets.has(key)) {
        nameSizeBuckets.set(key, []);
      }
      nameSizeBuckets.get(key).push(fileDoc);
    }

    for (const bucketItems of nameSizeBuckets.values()) {
      if (bucketItems.length >= 2) {
        const normalizedName = String(bucketItems[0]?.name || '').trim().toLowerCase();
        duplicateGroups.push(
          buildDuplicateGroup(bucketItems, 'name_size', { normalizedName })
        );
      }
    }

    duplicateGroups.sort((a, b) => b.reclaimableBytes - a.reclaimableBytes);

    const rawLargestFiles = [...activeFiles]
      .sort((a, b) => (Number(b.size) || 0) - (Number(a.size) || 0))
      .slice(0, 15);

    const largestFiles = rawLargestFiles.map((fileDoc) => {
      const { folderName, folderPath } = resolveFolderInfo(fileDoc);
      return {
        _id: fileDoc._id,
        name: fileDoc.originalName || fileDoc.name || 'Untitled',
        originalName: fileDoc.originalName || fileDoc.name || 'Untitled',
        size: Number(fileDoc.size) || 0,
        mimeType: fileDoc.mimeType || fileDoc.mimetype || 'application/octet-stream',
        folderId: fileDoc.folder || fileDoc.folderId || null,
        folderName,
        folderPath,
        uploadedAt: fileDoc.uploadedAt || fileDoc.createdAt || null,
      };
    });

    const totalReclaimableBytes = duplicateGroups.reduce(
      (sum, g) => sum + (Number(g.reclaimableBytes) || 0),
      0
    );

    return res.status(200).json({
      success: true,
      totalReclaimableBytes,
      duplicateGroups,
      largestFiles,
    });
  } catch (err) {
    console.error('[Storage Cleaner Error]:', err);
    return res.status(500).json({ error: 'Failed to scan storage cleaner metrics' });
  }
});

// -------------------------------------------------------------
// 1. SECURE FILE ACCESS / PREVIEW URL (Fixes 404 on /:id/access)
// -------------------------------------------------------------
router.get('/:id/access', authMiddleware, async (req, res) => {
  try {
    const rawUserId = req.user.id || req.user._id || req.user.userId;
    attachVaultEdgeCookie(res, rawUserId);

    const { file, isSharedRecipientAccess, accessGateError } = await resolveAccessibleFileForUser(
      rawUserId,
      req.params.id
    );

    if (accessGateError) {
      return res.status(accessGateError.status).json({
        error: accessGateError.error,
        code: accessGateError.code,
      });
    }

    if (!file) {
      return res.status(404).json({ error: 'File not found or unauthorized' });
    }

    if (file.isMalicious || file.securityStatus === 'threat_purged') {
      return res.status(403).json({ error: 'Access denied: File flagged as threat.' });
    }

    const targetKey = resolveS3FileKey(file);

    if (!targetKey) {
      return res.status(400).json({ error: 'S3 Key missing' });
    }

    const isDownload = req.query.download === 'true';
    const cacheKey = `${file._id}:${targetKey}`;

    if (!isDownload && !isSharedRecipientAccess) {
      const cached = accessUrlCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return res.json({
          success: true,
          accessUrl: cached.url,
          downloadUrl: cached.url,
          url: cached.url,
          thumbnailUrl: cached.thumbnailUrl || null,
          file: {
            ...file,
            thumbnailUrl: cached.thumbnailUrl || null,
          },
        });
      }
    }

    const bucket = process.env.AWS_S3_BUCKET || process.env.AWS_BUCKET_NAME || process.env.AWS_S3_BUCKET_NAME;
    const disposition = isDownload
      ? `attachment; filename="${encodeURIComponent(file.name || file.originalName || 'file')}"`
      : `inline; filename="${encodeURIComponent(file.name || file.originalName || 'file')}"`;

    const command = new GetObjectCommand({
      Bucket: bucket,
      Key: targetKey,
      ResponseContentDisposition: disposition,
    });

    // Presigned GET expiry: 60s for explicit download, 300s (5m) for preview
    const expiresIn = isDownload ? 60 : 300;
    const rawUrl = await getSignedUrl(s3Client, command, { expiresIn });
    // Shared recipients must receive direct presigned B2 URLs (cg_vault_session isolates CDN paths per tenant)
    const accessUrl = isSharedRecipientAccess ? rawUrl : formatCdnDownloadUrl(rawUrl, req, rawUserId);

    let thumbnailUrl = null;
    if (file.thumbnailKey && bucket) {
      try {
        const thumbUrl = await getSignedUrl(
          s3Client,
          new GetObjectCommand({
            Bucket: bucket,
            Key: file.thumbnailKey,
          }),
          { expiresIn: 300 }
        );
        thumbnailUrl = isSharedRecipientAccess ? thumbUrl : formatCdnDownloadUrl(thumbUrl, req, rawUserId);
      } catch (e) {
        console.warn(`Failed to sign thumbnail URL in access for ${file.name}:`, e.message);
      }
    }

    if (!isDownload && !isSharedRecipientAccess) {
      accessUrlCache.set(cacheKey, {
        url: accessUrl,
        thumbnailUrl,
        expiresAt: Date.now() + ACCESS_CACHE_TTL_MS, // 4-minute TTL
      });

      // Periodic memory guard
      if (accessUrlCache.size > 2000) {
        const now = Date.now();
        for (const [k, v] of accessUrlCache.entries()) {
          if (v.expiresAt <= now) accessUrlCache.delete(k);
        }
      }
    }

    return res.json({
      success: true,
      accessUrl,
      downloadUrl: accessUrl,
      url: accessUrl,
      thumbnailUrl,
      file: {
        ...file,
        thumbnailUrl,
      },
    });
  } catch (err) {
    console.error('Error generating access URL:', err);
    return res.status(500).json({ error: 'Failed to generate secure access URL' });
  }
});

// -------------------------------------------------------------
// 1b. ZERO-RAM ZIP STREAM FALLBACK (CORS fallback for localhost / browser fetch)
// -------------------------------------------------------------
router.get('/:id/stream-zip', authMiddleware, async (req, res) => {
  try {
    const rawUserId = req.user.id || req.user._id || req.user.userId;
    const { file, accessGateError } = await resolveAccessibleFileForUser(rawUserId, req.params.id);

    if (accessGateError) {
      return res.status(accessGateError.status).json({
        error: accessGateError.error,
        code: accessGateError.code,
      });
    }

    if (!file) {
      return res.status(404).json({ error: 'File not found or unauthorized' });
    }

    if (file.isMalicious || file.securityStatus === 'threat_purged') {
      return res.status(403).json({ error: 'Access denied: File flagged as threat.' });
    }

    if (Number(file.size) > MAX_ZIP_PROXY_BYTES) {
      return res.status(413).json({
        error: 'Archive exceeds 500 MB preview limit. Please download to view.',
      });
    }

    const targetKey = resolveS3FileKey(file);
    if (!targetKey) {
      return res.status(400).json({ error: 'S3 Key missing' });
    }

    const bucket =
      process.env.AWS_S3_BUCKET ||
      process.env.AWS_BUCKET_NAME ||
      process.env.AWS_S3_BUCKET_NAME ||
      process.env.B2_BUCKET_NAME;

    if (!bucket) {
      return res.status(500).json({ error: 'Storage bucket not configured' });
    }

    const s3Response = await s3Client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: targetKey,
      })
    );

    const bodyStream = s3Response?.Body;
    if (!bodyStream || typeof bodyStream.pipe !== 'function') {
      return res.status(502).json({ error: 'Invalid archive stream returned by storage' });
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Cache-Control', 'no-store');
    if (Number.isFinite(s3Response.ContentLength)) {
      res.setHeader('Content-Length', String(s3Response.ContentLength));
    }

    const cleanupStream = () => {
      try {
        bodyStream.destroy?.();
      } catch (_) {}
    };

    req.on('close', cleanupStream);
    bodyStream.on('error', (streamErr) => {
      console.error('[stream-zip] Upstream B2 stream error:', streamErr);
      if (!res.headersSent) {
        return res.status(502).json({ error: 'Failed to stream archive' });
      }
      res.destroy(streamErr);
    });

    return bodyStream.pipe(res);
  } catch (err) {
    console.error('[stream-zip] Error streaming archive:', err);
    if (!res.headersSent) {
      return res.status(500).json({ error: 'Failed to stream archive' });
    }
    return undefined;
  }
});

// -------------------------------------------------------------
// 2. LIST FILES FOR FOLDER
// -------------------------------------------------------------
router.get('/', authMiddleware, async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    attachVaultEdgeCookie(res, rawUserId);

    const isRecent = req.query.recent === 'true';
    const searchQuery = (req.query.search || '').trim().slice(0, 100);
    const targetFolderId = req.query.folderId || req.query.folder || null;
    const hasTargetFolder = Boolean(targetFolderId && targetFolderId !== 'null' && targetFolderId !== 'undefined');

    const limit = req.query.limit !== undefined 
      ? parseInt(req.query.limit, 10) 
      : (isRecent ? 10 : 0);
    const skip = parseInt(req.query.skip, 10) || 0;

    // Base filter
    const baseFilter = {
      isTrash: { $ne: true },
      securityStatus: { $in: ['clean', 'unverified'] },
    };

    // FOLDER SCOPING:
    if (hasTargetFolder) {
      // 1. Explicit folder targeted -> scope strictly to that folder
      baseFilter.$or = [
        { folder: targetFolderId },
        { folderId: targetFolderId },
      ];
    } else if (!isRecent && !searchQuery) {
      // 2. Only restrict to root directory ("Home") when browsing Home WITHOUT search or recent
      baseFilter.folder = null;
      baseFilter.folderId = null;
    }
    // 3. When isRecent === true OR searchQuery is active without folderId -> search across ALL folders!

    // Search filter (ReDoS-safe)
    if (searchQuery) {
      const safeSearch = escapeRegex(searchQuery);
      baseFilter.$and = [
        {
          $or: [
            { name: { $regex: safeSearch, $options: 'i' } },
            { originalName: { $regex: safeSearch, $options: 'i' } },
          ],
        },
      ];
    }

    const query = typeof buildTenantQuery === 'function'
      ? buildTenantQuery(rawUserId, baseFilter)
      : { userId: rawUserId, ...baseFilter };

    const totalCount = await File.countDocuments(query);

    let fileQuery = File.find(query)
      .select('name originalName diskName sanitizedName size mimeType mimetype s3Key thumbnailKey securityStatus isMalicious uploadedAt createdAt folder folderId')
      .sort({ uploadedAt: -1, createdAt: -1 });

    if (skip > 0) fileQuery = fileQuery.skip(skip);
    if (limit > 0) fileQuery = fileQuery.limit(limit);

    const rawFiles = await fileQuery.lean();

    const bucket = process.env.AWS_S3_BUCKET || process.env.AWS_BUCKET_NAME || process.env.AWS_S3_BUCKET_NAME;

    const files = await Promise.all(
      rawFiles.map(async (file) => {
        let thumbnailUrl = null;
        if (file.thumbnailKey && bucket) {
          try {
            thumbnailUrl = await getSignedUrl(
              s3Client,
              new GetObjectCommand({
                Bucket: bucket,
                Key: file.thumbnailKey,
              }),
              { expiresIn: 300 } // 5 minutes for thumbnails
            );
            thumbnailUrl = formatCdnDownloadUrl(thumbnailUrl, req, rawUserId);
          } catch (e) {
            console.warn(`Failed to sign thumbnail URL for ${file.name}:`, e.message);
          }
        }

        return {
          ...file,
          _id: file._id.toString(),
          id: file.s3Key || file._id.toString(),
          diskName: file.sanitizedName || file.diskName || file.s3Key || file.name,
          name: file.name || file.originalName,
          folderId: file.folderId ? file.folderId.toString() : (file.folder ? file.folder.toString() : null),
          isFolder: false,
          date: new Date(file.uploadedAt || file.createdAt || Date.now()).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
          mtimeMs: new Date(file.uploadedAt || file.createdAt || Date.now()).getTime(),
          size: file.size,
          status: (file.securityStatus === 'clean' || file.securityStatus === 'Safe') ? 'Safe' : (file.securityStatus || 'Safe'),
          securityStatus: file.securityStatus || (file.status === 'Safe' ? 'clean' : file.status),
          type: (file.originalName || file.name || '').split('.').pop(),
          thumbnailUrl,
        };
      })
    );

    res.set('X-Total-Count', String(totalCount));

    // If recent was requested, return pagination metadata
    if (isRecent) {
      return res.status(200).json({
        files,
        total: totalCount,
        hasMore: skip + files.length < totalCount,
      });
    }

    // Otherwise return standard array for folder navigation
    return res.status(200).json(files);
  } catch (err) {
    console.error('Error fetching files:', err);
    return res.status(500).json({ error: 'Failed to retrieve files' });
  }
});

// -------------------------------------------------------------
// 3. PRESIGNED UPLOAD URL GENERATION
// -------------------------------------------------------------
router.post('/presigned-url', authMiddleware, async (req, res) => {
  try {
    // 1. Accept any standard property naming convention
    const rawFileName = req.body.fileName || req.body.name || req.body.filename || req.body.originalName;
    const normalizedRawName = typeof rawFileName === 'string' ? rawFileName.replace(/:/g, '-') : rawFileName;
    const nameVal = validateVaultItemName(normalizedRawName);
    if (!nameVal.valid) {
      return res.status(400).json({ error: nameVal.error, message: nameVal.error });
    }
    const fileName = nameVal.sanitized;

    const fileSize = req.body.fileSize !== undefined ? req.body.fileSize : req.body.size;
    const mimeType = req.body.mimeType || req.body.type || req.body.contentType || 'application/octet-stream';
    const userId = req.user.id || req.user._id;
    const activeFolder = req.body.folderId || req.body.folder || null;
    let validFolder = null;
    if (activeFolder && activeFolder !== 'null' && activeFolder !== 'undefined' && activeFolder !== '') {
      if (!mongoose.Types.ObjectId.isValid(String(activeFolder))) {
        return res.status(404).json({ error: 'Target folder not found or access denied' });
      }
      const targetFolder = await Folder.findOne(
        buildTenantQuery(userId, { _id: activeFolder, isTrash: { $ne: true } })
      ).select('_id').lean();
      if (!targetFolder) {
        return res.status(404).json({ error: 'Target folder not found or access denied' });
      }
      validFolder = targetFolder._id;
    }

    const parsedFileSize = Number(fileSize);
    if (!Number.isFinite(parsedFileSize) || parsedFileSize <= 0) {
      return res.status(400).json({ error: 'Valid non-zero file size is required', message: 'Invalid file size' });
    }

    // 2. Storage Quota Enforcement
    const user = await User.findById(userId).select('plan trialExpiresAt storageUsed storageLimit subscription').lean();
    if (!user) return res.status(404).json({ error: 'User not found' });

    const now = new Date();
    if ((user.plan === 'trial' || user.subscription?.planId === 'trial') && user.trialExpiresAt && new Date(user.trialExpiresAt) <= now) {
      return res.status(403).json({
        error: 'Your 14-day evaluation trial has ended. Select a plan to restore upload privileges.',
        code: 'TRIAL_EXPIRED'
      });
    }

    if (user.subscription?.status === 'past_due') {
      return res.status(403).json({
        error: 'Your vault is in a read-only grace period. Renew or upgrade your plan to resume uploads.',
        code: 'SUBSCRIPTION_PAST_DUE'
      });
    }

    if (user.subscription?.status === 'expired') {
      return res.status(403).json({
        error: 'Your subscription has expired. Select a plan on the Pricing page to resume uploading.',
        code: 'SUBSCRIPTION_EXPIRED'
      });
    }

    // Storage Quota Enforcement (with in-flight pending_scan quota accounting)
    const uploadSize = Number(fileSize);
    const storageLimit = user.storageLimit || 5368709120;
    const thirtyMinsAgo = new Date(Date.now() - 30 * 60 * 1000);
    const pendingAggregation = await File.aggregate([
      {
        $match: {
          $or: [
            { userId: new mongoose.Types.ObjectId(String(userId)) },
            { user: new mongoose.Types.ObjectId(String(userId)) },
          ],
          securityStatus: 'pending_scan',
          createdAt: { $gte: thirtyMinsAgo },
        },
      },
      { $group: { _id: null, totalPending: { $sum: '$size' } } },
    ]);
    const inFlightPendingBytes = pendingAggregation.length > 0 ? (pendingAggregation[0].totalPending || 0) : 0;
    const effectiveUsed = (user.storageUsed || 0) + inFlightPendingBytes;

    if (effectiveUsed + uploadSize > storageLimit) {
      // Determine suggested upgrade tier based on current quota
      let suggestedUpgrade = 'tier_100gb';
      if (storageLimit >= 200 * 1024 * 1024 * 1024) {
        suggestedUpgrade = null; // Max tier reached
      } else if (storageLimit >= 100 * 1024 * 1024 * 1024) {
        suggestedUpgrade = 'tier_200gb';
      }

      return res.status(403).json({
        error: 'Storage quota exceeded. Please upgrade your vault to complete this upload.',
        code: 'QUOTA_EXCEEDED',
        storageUsed: user.storageUsed || 0,
        inFlightPendingBytes,
        effectiveUsed,
        storageLimit,
        requiredBytes: uploadSize,
        suggestedUpgrade
      });
    }

    const sanitized = String(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const s3Key = `uploads/${userId}/${Date.now()}-${sanitized}`;

    // 3. Pre-create MongoDB record
    const newFile = await File.create({
      name: fileName,
      originalName: fileName,
      sanitizedName: sanitized,
      diskName: sanitized,
      size: Number(fileSize),
      mimeType,
      mimetype: mimeType,
      s3Key,
      userId,
      user: userId,
      folder: validFolder,
      folderId: validFolder,
      isTrash: false,
      isDeleted: false,
      isMalicious: false,
      securityStatus: 'pending_scan',
      uploadedAt: new Date(),
      createdAt: new Date(),
    });

    const bucket = process.env.AWS_S3_BUCKET || process.env.AWS_BUCKET_NAME || process.env.AWS_S3_BUCKET_NAME;
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: s3Key,
      ContentType: mimeType,
    });

    let presignedUrl;
    try {
      presignedUrl = await getSignedUrl(s3Client, command, { expiresIn: 900 });
    } catch (signErr) {
      console.error('[Presigned URL Signing Error]:', signErr.message || signErr);
      await File.deleteOne({ _id: newFile._id });
      return res.status(502).json({ error: 'Storage provider error generating upload ticket. Please retry.' });
    }

    return res.status(200).json({
      presignedUrl,
      signedUrl: presignedUrl,
      fileId: newFile._id,
      s3Key,
      fileKey: s3Key,
    });
  } catch (err) {
    console.error('Presigned URL error:', err);
    const statusCode = err?.status || err?.response?.status || err?.$metadata?.httpStatusCode;
    const errCode = err?.code || err?.name;
    const isTransient = Boolean(
      !statusCode ||
      statusCode >= 500 ||
      statusCode === 429 ||
      errCode === 'ECONNRESET' ||
      errCode === 'ETIMEDOUT' ||
      errCode === 'ECONNABORTED' ||
      errCode === 'MongoNetworkError' ||
      errCode === 'MongoServerSelectionError'
    );
    if (isTransient) {
      return res.status(503).json({
        error: 'Temporary server error while finalizing upload. Please retry.',
        retryable: true,
      });
    }
    return res.status(500).json({ error: 'Failed to generate upload ticket' });
  }
});

// POST /api/files/multipart/init — Initialize multipart upload for large files (>= 25 MB)
router.post('/multipart/init', authMiddleware, async (req, res) => {
  try {
    const { fileName: rawFileName, fileSize, mimeType, folderId, folder } = req.body;
    const normalizedRawName = typeof rawFileName === 'string' ? rawFileName.replace(/:/g, '-') : rawFileName;
    const nameVal = validateVaultItemName(normalizedRawName);
    if (!nameVal.valid) {
      return res.status(400).json({ error: nameVal.error, message: nameVal.error });
    }
    const fileName = nameVal.sanitized;

    const userId = req.user.id || req.user._id;
    const activeFolder = folderId || folder || null;
    let validFolder = null;
    if (activeFolder && activeFolder !== 'null' && activeFolder !== 'undefined' && activeFolder !== '') {
      if (!mongoose.Types.ObjectId.isValid(String(activeFolder))) {
        return res.status(404).json({ error: 'Target folder not found or access denied' });
      }
      const targetFolder = await Folder.findOne(
        buildTenantQuery(userId, { _id: activeFolder, isTrash: { $ne: true } })
      ).select('_id').lean();
      if (!targetFolder) {
        return res.status(404).json({ error: 'Target folder not found or access denied' });
      }
      validFolder = targetFolder._id;
    }

    const parsedFileSize = Number(fileSize);
    if (!Number.isFinite(parsedFileSize) || parsedFileSize <= 0) {
      return res.status(400).json({ error: 'Valid non-zero file size is required', message: 'Invalid file size' });
    }

    // 1. Pre-flight storage quota and write-lock checks (identical to single-PUT)
    const user = await User.findById(userId).select('plan trialExpiresAt storageUsed storageLimit subscription').lean();
    if (!user) return res.status(404).json({ error: 'User not found' });

    const now = new Date();
    if ((user.plan === 'trial' || user.subscription?.planId === 'trial') && user.trialExpiresAt && new Date(user.trialExpiresAt) <= now) {
      return res.status(403).json({
        error: 'Your 14-day evaluation trial has ended. Select a plan to restore upload privileges.',
        code: 'TRIAL_EXPIRED'
      });
    }

    if (user.subscription?.status === 'past_due') {
      return res.status(403).json({
        error: 'Your vault is in a read-only grace period. Renew or upgrade your plan to resume uploads.',
        code: 'SUBSCRIPTION_PAST_DUE'
      });
    }

    if (user.subscription?.status === 'expired') {
      return res.status(403).json({
        error: 'Your subscription has expired. Select a plan on the Pricing page to resume uploading.',
        code: 'SUBSCRIPTION_EXPIRED'
      });
    }

    const numericFileSize = Number(fileSize);
    const limit = user.storageLimit || 5368709120;
    const thirtyMinsAgo = new Date(Date.now() - 30 * 60 * 1000);
    const pendingAggregation = await File.aggregate([
      {
        $match: {
          $or: [
            { userId: new mongoose.Types.ObjectId(String(userId)) },
            { user: new mongoose.Types.ObjectId(String(userId)) },
          ],
          securityStatus: 'pending_scan',
          createdAt: { $gte: thirtyMinsAgo },
        },
      },
      { $group: { _id: null, totalPending: { $sum: '$size' } } },
    ]);
    const inFlightPendingBytes = pendingAggregation.length > 0 ? (pendingAggregation[0].totalPending || 0) : 0;
    const effectiveUsed = (user.storageUsed || 0) + inFlightPendingBytes;

    if (effectiveUsed + numericFileSize > limit) {
      let suggestedUpgrade = 'tier_100gb';
      if (limit >= 200 * 1024 * 1024 * 1024) {
        suggestedUpgrade = null;
      } else if (limit >= 100 * 1024 * 1024 * 1024) {
        suggestedUpgrade = 'tier_200gb';
      }

      return res.status(403).json({
        error: 'Storage quota exceeded. Upgrade required.',
        code: 'QUOTA_EXCEEDED',
        storageUsed: user.storageUsed || 0,
        inFlightPendingBytes,
        effectiveUsed,
        storageLimit: limit,
        requiredBytes: numericFileSize,
        suggestedUpgrade,
      });
    }

    // 2. Key generation & MongoDB pre-creation
    const sanitized = String(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const s3Key = `uploads/${userId}/${Date.now()}-${sanitized}`;
    const contentType = mimeType || 'application/octet-stream';

    const newFile = await File.create({
      name: fileName,
      originalName: fileName,
      sanitizedName: sanitized,
      diskName: sanitized,
      size: Number(fileSize),
      mimeType: contentType,
      mimetype: contentType,
      s3Key,
      userId,
      user: userId,
      folder: validFolder,
      folderId: validFolder,
      isTrash: false,
      isDeleted: false,
      isMalicious: false,
      securityStatus: 'pending_scan',
      uploadedAt: new Date(),
      createdAt: new Date(),
    });

    const bucket = process.env.AWS_S3_BUCKET || process.env.AWS_BUCKET_NAME || process.env.AWS_S3_BUCKET_NAME;

    // 3. Initiate S3 / Backblaze B2 Multipart Session
    const createCmd = new CreateMultipartUploadCommand({
      Bucket: bucket,
      Key: s3Key,
      ContentType: contentType,
    });

    let UploadId;
    try {
      const initResult = await s3Client.send(createCmd);
      UploadId = initResult.UploadId;
    } catch (s3Err) {
      console.error('[Multipart Init S3 Error]:', s3Err.message || s3Err);
      await File.deleteOne({ _id: newFile._id });
      return res.status(502).json({ error: 'Storage provider error initiating multipart session. Please retry.' });
    }

    // 4. Mobile-optimized adaptive part sizing: 10–16 MB per part
    const MB = 1024 * 1024;
    let partSize = 10 * MB; // Files < 250 MB
    if (fileSize >= 1024 * MB) {
      partSize = 16 * MB; // Files >= 1 GB (6 x 16 MB = 96 MB active RAM per file)
    } else if (fileSize >= 250 * MB) {
      partSize = 12 * MB; // Files 250 MB to < 1 GB
    }
    const minPartSizeForLimit = Math.ceil(fileSize / 9500);
    if (partSize < minPartSizeForLimit) {
      partSize = minPartSizeForLimit;
    }
    const totalParts = Math.ceil(numericFileSize / partSize);

    let partUrls;
    try {
      partUrls = await Promise.all(
        Array.from({ length: totalParts }, async (_, idx) => {
          const partNumber = idx + 1;
          const partCmd = new UploadPartCommand({
            Bucket: bucket,
            Key: s3Key,
            UploadId,
            PartNumber: partNumber,
          });
          const signedUrl = await getSignedUrl(s3Client, partCmd, { expiresIn: 14400 });
          return { partNumber, uploadUrl: signedUrl, signedUrl };
        })
      );
    } catch (signErr) {
      console.error('[Multipart Part Signing Error]:', signErr.message || signErr);
      try {
        await s3Client.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: s3Key, UploadId }));
      } catch (abortErr) {}
      await File.deleteOne({ _id: newFile._id });
      return res.status(502).json({ error: 'Storage provider error generating part signatures. Please retry.' });
    }

    return res.status(200).json({
      success: true,
      fileId: newFile._id,
      s3Key,
      uploadId: UploadId,
      partSize,
      chunkSize: partSize,
      totalParts,
      partUrls,
    });
  } catch (err) {
    console.error('[Multipart Init Error]:', err);
    return res.status(500).json({ error: 'Failed to initialize multipart upload' });
  }
});

// POST /api/files/multipart/sign-part — Fallback single-part signer
router.post('/multipart/sign-part', authMiddleware, async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const { fileId, s3Key, uploadId, partNumber } = req.body;
    if (!fileId || !s3Key || !uploadId || !partNumber) {
      return res.status(400).json({ error: 'Missing required sign-part parameters' });
    }
    if (!mongoose.Types.ObjectId.isValid(String(fileId))) {
      return res.status(400).json({ error: 'Invalid fileId' });
    }

    const file = await File.findOne(buildTenantQuery(rawUserId, { _id: fileId })).select('s3Key securityStatus');
    if (!file) {
      return res.status(404).json({ error: 'File record not found' });
    }
    if (file.s3Key !== s3Key) {
      return res.status(403).json({ error: 'Storage key mismatch for file record' });
    }
    if (file.securityStatus !== 'pending_scan') {
      return res.status(409).json({ error: 'Upload is already finalized and cannot sign parts' });
    }

    const bucket = process.env.AWS_S3_BUCKET || process.env.AWS_BUCKET_NAME || process.env.AWS_S3_BUCKET_NAME;
    const partCmd = new UploadPartCommand({
      Bucket: bucket,
      Key: file.s3Key,
      UploadId: uploadId,
      PartNumber: Number(partNumber),
    });
    const signedUrl = await getSignedUrl(s3Client, partCmd, { expiresIn: 14400 });
    return res.status(200).json({ partNumber: Number(partNumber), uploadUrl: signedUrl, signedUrl });
  } catch (err) {
    console.error('[Sign Part Error]:', err.message || err);
    return res.status(502).json({ error: 'Failed to sign part' });
  }
});

// POST /api/files/multipart/complete — Assemble uploaded chunks into final object
router.post('/multipart/complete', authMiddleware, async (req, res) => {
  try {
    const { fileId, s3Key, uploadId, parts } = req.body;
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const userId = rawUserId;

    if (!fileId || !s3Key || !uploadId || !Array.isArray(parts) || parts.length === 0) {
      return res.status(400).json({ error: 'Missing required multipart completion parameters' });
    }

    if (!mongoose.Types.ObjectId.isValid(String(fileId))) {
      return res.status(400).json({ error: 'Invalid fileId' });
    }

    const file = await File.findOne(buildTenantQuery(rawUserId, { _id: fileId }));
    if (!file) return res.status(404).json({ error: 'File record not found' });

    if (file.s3Key !== s3Key) {
      return res.status(403).json({ error: 'Storage key mismatch for file record' });
    }
    if (file.securityStatus !== 'pending_scan') {
      return res.status(409).json({ error: 'Upload is already finalized' });
    }

    if (!file.size || file.size <= 0) {
      return res.status(400).json({ error: 'Invalid or empty file size for multipart completion' });
    }

    // Write-lock enforcement
    const user = await User.findById(userId).select('plan trialExpiresAt subscription').lean();
    if (user) {
      const now = new Date();
      if ((user.plan === 'trial' || user.subscription?.planId === 'trial') && user.trialExpiresAt && new Date(user.trialExpiresAt) <= now) {
        return res.status(403).json({
          error: 'Your 14-day evaluation trial has ended. Select a plan to restore upload privileges.',
          code: 'TRIAL_EXPIRED',
        });
      }
      if (user.subscription?.status === 'past_due') {
        return res.status(403).json({
          error: 'Your vault is in a read-only grace period. Renew or upgrade your plan to resume uploads.',
          code: 'SUBSCRIPTION_PAST_DUE',
        });
      }
      if (user.subscription?.status === 'expired') {
        return res.status(403).json({
          error: 'Your subscription has expired. Select a plan on the Pricing page to resume uploading.',
          code: 'SUBSCRIPTION_EXPIRED',
        });
      }
    }

    // S3 and Backblaze B2 strictly require parts sorted ascending by PartNumber
    const sortedParts = [...parts]
      .sort((a, b) => Number(a.PartNumber) - Number(b.PartNumber))
      .map((p) => ({
        PartNumber: Number(p.PartNumber),
        ETag: p.ETag,
      }));

    const bucket = process.env.AWS_S3_BUCKET || process.env.AWS_BUCKET_NAME || process.env.AWS_S3_BUCKET_NAME;
    try {
      await s3Client.send(
        new CompleteMultipartUploadCommand({
          Bucket: bucket,
          Key: s3Key,
          UploadId: uploadId,
          MultipartUpload: { Parts: sortedParts },
        })
      );
    } catch (s3Err) {
      console.error('[Multipart Complete S3 Error]:', s3Err.message || s3Err);
      return res.status(502).json({
        error: 'Storage provider error during multipart assembly. Please retry.',
        details: s3Err.message,
      });
    }

    return res.status(200).json({ success: true, fileId, s3Key });
  } catch (err) {
    console.error('[Multipart Complete Error]:', err.message || err);
    return res.status(500).json({ error: 'Failed to assemble multipart upload', details: err.message });
  }
});

// In-memory set lock to serialize and coalesce concurrent abort calls for the same s3Key
const activeAborts = new Set();

// POST /api/files/cancel-upload & POST /api/files/multipart/abort — Clean up S3 objects & pending DB records
const handleCancelUpload = async (req, res) => {
  const { fileId, s3Key, uploadId } = req.body;
  const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
  const bucket = process.env.AWS_S3_BUCKET || process.env.AWS_BUCKET_NAME || process.env.AWS_S3_BUCKET_NAME;

  // Verify ownership and key isolation
  const userMatch = buildTenantQuery(rawUserId);

  // Look up the File document before deleting to obtain s3Key and thumbnailKey
  let existingFile = null;
  const lookupFilter = {
    ...userMatch,
    ...(fileId && mongoose.Types.ObjectId.isValid(String(fileId))
      ? { _id: fileId }
      : (s3Key ? { s3Key } : {})),
  };
  if (lookupFilter._id || lookupFilter.s3Key) {
    try {
      existingFile = await File.findOne(lookupFilter).select('s3Key thumbnailKey securityStatus').lean();
    } catch (e) {
      // ignore lookup error
    }
  }

  const effectiveS3Key = s3Key || existingFile?.s3Key;
  const lockKey = effectiveS3Key || (fileId ? String(fileId) : null);

  // In-memory lock: coalesce concurrent abort calls for the same key
  if (lockKey && activeAborts.has(lockKey)) {
    return res.status(200).json({ success: true, message: 'Abort already in progress' });
  }

  if (lockKey) {
    activeAborts.add(lockKey);
  }

  try {
    // 1. Abort explicit uploadId AND any open multipart uploads matching Prefix: s3Key via ListMultipartUploadsCommand + AbortMultipartUploadCommand
    if (effectiveS3Key && uploadId) {
      try {
        await s3Client.send(
          new AbortMultipartUploadCommand({
            Bucket: bucket,
            Key: effectiveS3Key,
            UploadId: uploadId,
          })
        );
      } catch (e) {
        if (e.name !== 'NoSuchUpload' && e.code !== 'NoSuchUpload') {
          console.warn('[Upload Abort Multipart S3 Notice]:', e.message);
        }
      }
    }

    if (effectiveS3Key) {
      const userPrefix = `uploads/${String(rawUserId)}/`;
      if (effectiveS3Key.startsWith(userPrefix)) {
        try {
          const listMultiRes = await s3Client.send(
            new ListMultipartUploadsCommand({
              Bucket: bucket,
              Prefix: effectiveS3Key,
            })
          );
          if (Array.isArray(listMultiRes.Uploads)) {
            for (const u of listMultiRes.Uploads) {
              if (u.Key === effectiveS3Key && u.UploadId && u.UploadId !== uploadId) {
                try {
                  await s3Client.send(
                    new AbortMultipartUploadCommand({
                      Bucket: bucket,
                      Key: u.Key,
                      UploadId: u.UploadId,
                    })
                  );
                } catch (abortErr) {
                  // Ignore NoSuchUpload
                }
              }
            }
          }
        } catch (listErr) {
          console.warn('[Multipart Fallback List Notice]:', listErr.message);
        }
      }
    }

    // 2. Run await permanentlyDeleteS3Keys(keysToPurge, rawUserId) immediately
    const keysToPurge = Array.from(
      new Set([s3Key, existingFile?.s3Key, existingFile?.thumbnailKey].filter(Boolean))
    );
    if (keysToPurge.length > 0) {
      try {
        await permanentlyDeleteS3Keys(keysToPurge, rawUserId);
      } catch (delErr) {
        console.warn('[Upload Abort S3 Purge Notice]:', delErr.message);
      }
    }

    // 3. Delete any pending_scan MongoDB records for that fileId / s3Key
    const deleteFilter = {
      ...userMatch,
      securityStatus: 'pending_scan',
      ...(fileId && mongoose.Types.ObjectId.isValid(String(fileId))
        ? { _id: fileId }
        : (effectiveS3Key ? { s3Key: effectiveS3Key } : {})),
    };

    if (deleteFilter._id || deleteFilter.s3Key) {
      await File.deleteMany(deleteFilter);
    }

    // 4. Late-Settling B2 Pod Sweep:
    // Schedule a non-blocking sweep 2000ms after abort so any 0 bytes hide marker created by
    // Backblaze B2's storage pod as in-flight TCP chunks drop is automatically purged via VersionId
    if (keysToPurge.length > 0) {
      setTimeout(async () => {
        try {
          await permanentlyDeleteS3Keys(keysToPurge, rawUserId);
        } catch (sweepErr) {
          // non-blocking cleanup
        } finally {
          if (lockKey) {
            activeAborts.delete(lockKey);
          }
        }
      }, 2000);
    } else {
      if (lockKey) {
        activeAborts.delete(lockKey);
      }
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    if (lockKey) {
      activeAborts.delete(lockKey);
    }
    console.error('[Cancel Upload Error]:', err);
    return res.status(500).json({ error: 'Failed to cancel upload' });
  }
};

router.post('/cancel-upload', authMiddleware, handleCancelUpload);
router.post('/multipart/abort', authMiddleware, handleCancelUpload);

// POST /api/files/refresh-presigned-url — Re-sign single-PUT upload URL after offline recovery
router.post('/refresh-presigned-url', authMiddleware, async (req, res) => {
  try {
    const { fileId } = req.body;
    const userId = req.user.id || req.user._id;

    if (!fileId) {
      return res.status(400).json({ error: 'fileId is required' });
    }
    if (!mongoose.Types.ObjectId.isValid(String(fileId))) {
      return res.status(400).json({ error: 'Invalid fileId' });
    }

    const file = await File.findOne({ _id: fileId, userId, securityStatus: 'pending_scan' }).lean();
    if (!file) {
      return res.status(404).json({ error: 'Pending upload record not found or already finalized' });
    }

    const bucket = process.env.AWS_S3_BUCKET || process.env.AWS_BUCKET_NAME || process.env.AWS_S3_BUCKET_NAME;
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: file.s3Key,
      ContentType: file.mimeType || 'application/octet-stream',
    });

    const presignedUrl = await getSignedUrl(s3Client, command, { expiresIn: 900 });
    return res.status(200).json({
      presignedUrl,
      fileId: file._id,
      s3Key: file.s3Key,
    });
  } catch (err) {
    console.error('[Refresh Presigned URL Error]:', err.message || err);
    return res.status(502).json({ error: 'Failed to refresh presigned upload URL' });
  }
});

// POST /api/files/multipart/refresh-part-url — Re-sign individual multipart chunk URL after offline recovery
router.post('/multipart/refresh-part-url', authMiddleware, async (req, res) => {
  try {
    const { fileId, s3Key, uploadId, partNumber } = req.body;
    const userId = req.user.id || req.user._id;
    const parsedPartNumber = Number(partNumber);

    if (!fileId || !s3Key || !uploadId || partNumber === undefined || partNumber === null || partNumber === '' || Number.isNaN(parsedPartNumber) || parsedPartNumber < 1 || parsedPartNumber > 10000) {
      return res.status(400).json({ error: 'Missing or invalid multipart part refresh parameters' });
    }
    if (!mongoose.Types.ObjectId.isValid(String(fileId))) {
      return res.status(400).json({ error: 'Invalid fileId' });
    }

    const file = await File.findOne({ _id: fileId, userId, s3Key, securityStatus: 'pending_scan' }).lean();
    if (!file) {
      return res.status(404).json({ error: 'Pending multipart upload record not found' });
    }

    const bucket = process.env.AWS_S3_BUCKET || process.env.AWS_BUCKET_NAME || process.env.AWS_S3_BUCKET_NAME;
    const partCmd = new UploadPartCommand({
      Bucket: bucket,
      Key: file.s3Key,
      UploadId: uploadId,
      PartNumber: parsedPartNumber,
    });

    const signedUrl = await getSignedUrl(s3Client, partCmd, { expiresIn: 14400 });
    return res.status(200).json({
      partNumber: parsedPartNumber,
      signedUrl,
    });
  } catch (err) {
    console.error('[Refresh Multipart Part URL Error]:', err.message || err);
    return res.status(502).json({ error: 'Failed to refresh multipart part URL' });
  }
});

// -------------------------------------------------------------
// 4. FINALIZE UPLOAD & THREAT AUTO-DELETE PIPELINE
// -------------------------------------------------------------
function isTransientUploadError(err) {
  const status = err?.status || err?.response?.status || err?.$metadata?.httpStatusCode;
  const code = err?.code || err?.name;
  return Boolean(
    !status ||
    status >= 500 ||
    status === 429 ||
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNABORTED' ||
    code === 'ERR_NETWORK' ||
    code === 'MongoNetworkError' ||
    code === 'MongoServerSelectionError'
  );
}

async function uploadThumbnailWithRetry(bucket, thumbS3Key, buffer, contentType) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await s3Client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: thumbS3Key,
          Body: buffer,
          ContentType: contentType,
        })
      );
      return true;
    } catch (thumbErr) {
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        continue;
      }
      console.warn('[Thumbnail S3 Save Notice]:', thumbErr.message || thumbErr);
      return false;
    }
  }
  return false;
}

router.post('/finalize-upload', authMiddleware, async (req, res) => {
  let file;
  try {
    const { fileId, sha256, thumbnail } = req.body;
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;

    if (!fileId || !mongoose.Types.ObjectId.isValid(String(fileId))) {
      return res.status(400).json({ error: 'Valid fileId is required' });
    }

    file = await File.findOne(buildTenantQuery(rawUserId, { _id: fileId }));
    if (!file) return res.status(404).json({ error: 'File record not found' });
    if (!file.s3Key) return res.status(400).json({ error: 'File storage key not found' });

    const normalizedSha256 =
      typeof sha256 === 'string' && /^[a-f0-9]{64}$/i.test(sha256.trim())
        ? sha256.trim().toLowerCase()
        : '';
    if (normalizedSha256) {
      file.sha256 = normalizedSha256;
    }

    const bucket = process.env.AWS_S3_BUCKET || process.env.AWS_BUCKET_NAME || process.env.AWS_S3_BUCKET_NAME;

    // 1. Idempotency Guard: If already clean & non-malicious, return immediately without re-scanning or double-incrementing quota
    if (file.securityStatus === 'clean' && !file.isMalicious) {
      if (normalizedSha256) {
        await File.updateOne(
          buildTenantQuery(rawUserId, { _id: file._id, $or: [{ sha256: null }, { sha256: { $exists: false } }] }),
          { $set: { sha256: normalizedSha256 } }
        );
      }
      const enrichedClean = await attachSignedThumbnailUrl(file, req, rawUserId, bucket);
      return res.status(200).json({ success: true, isMalicious: false, file: enrichedClean });
    }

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
      console.error('[S3 HeadObject Error]:', headErr.message || headErr);
      const headStatus = headErr?.$metadata?.httpStatusCode;
      if (headErr?.name === 'NotFound' || headStatus === 404) {
        return res.status(400).json({ success: false, error: 'Uploaded object not found in storage.' });
      }
      throw headErr;
    }

    // Guard against size <= 0: reject empty files immediately
    if (actualBytes === undefined || actualBytes === null || actualBytes <= 0) {
      console.warn(`[Finalize Upload Guard] Rejecting empty or corrupted file ${file._id} (${file.s3Key}) with size ${actualBytes}`);
      try {
        await permanentlyDeleteS3Keys([file.s3Key, file.thumbnailKey].filter(Boolean), rawUserId);
      } catch (delErr) {
        console.error('[Finalize Empty Delete S3 Error]:', delErr.message);
      }
      await File.deleteOne({ _id: file._id });
      return res.status(400).json({
        success: false,
        error: 'Uploaded file is empty (0 bytes) or could not be read from device.',
      });
    }

    // Enforce storage quota against actual S3 bytes
    const user = await User.findById(rawUserId);
    const now = new Date();
    if (
      user &&
      (user.plan === 'trial' || user.subscription?.planId === 'trial') &&
      user.trialExpiresAt &&
      new Date(user.trialExpiresAt) <= now
    ) {
      try {
        await permanentlyDeleteS3Keys([file.s3Key, file.thumbnailKey].filter(Boolean), rawUserId);
      } catch (delErr) {}
      await File.deleteOne({ _id: file._id });
      return res.status(403).json({
        error: 'Your 14-day evaluation trial has ended. Select a plan to restore upload privileges.',
        code: 'TRIAL_EXPIRED',
      });
    }
    if (user && user.subscription?.status === 'past_due') {
      try {
        await permanentlyDeleteS3Keys([file.s3Key, file.thumbnailKey].filter(Boolean), rawUserId);
      } catch (delErr) {}
      await File.deleteOne({ _id: file._id });
      return res.status(403).json({
        success: false,
        error: 'Uploads locked: subscription is past due or over quota.',
        code: 'SUBSCRIPTION_PAST_DUE'
      });
    }
    if (user && user.subscription?.status === 'expired') {
      try {
        await permanentlyDeleteS3Keys([file.s3Key, file.thumbnailKey].filter(Boolean), rawUserId);
      } catch (delErr) {}
      await File.deleteOne({ _id: file._id });
      return res.status(403).json({
        error: 'Your subscription has expired. Select a plan on the Pricing page to resume uploading.',
        code: 'SUBSCRIPTION_EXPIRED'
      });
    }
    if (user && user.storageUsed + actualBytes > user.storageLimit) {
      try {
        await permanentlyDeleteS3Keys([file.s3Key, file.thumbnailKey].filter(Boolean), rawUserId);
      } catch (delErr) {}
      await File.deleteOne({ _id: file._id });
      return res.status(403).json({ success: false, error: 'Storage limit exceeded by uploaded file.' });
    }

    file.size = actualBytes;

    if (normalizedSha256) {
      file.sha256 = normalizedSha256;
    }

    // Normalize generic octet-stream MIME type for known image extensions (.heic, .heif, .avif, etc.)
    const resolvedImageMime = inferImageMimeType(file.originalName || file.name, file.mimeType || file.mimetype);
    if (resolvedImageMime !== (file.mimeType || file.mimetype)) {
      file.mimeType = resolvedImageMime;
      file.mimetype = resolvedImageMime;
    }

    if (thumbnail && typeof thumbnail === 'string' && thumbnail.startsWith('data:image/')) {
      try {
        const matches = thumbnail.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (matches) {
          const rawSubtype = matches[1].toLowerCase();
          const ext = rawSubtype === 'jpeg' ? 'jpg' : rawSubtype === 'svg+xml' ? 'svg' : rawSubtype;
          const contentType = rawSubtype === 'jpg' ? 'image/jpeg' : `image/${rawSubtype}`;
          const buffer = Buffer.from(matches[2], 'base64');
          const thumbS3Key = `thumbnails/${rawUserId}/${Date.now()}-${file._id}.${ext}`;
          const thumbBucket = process.env.AWS_S3_BUCKET || process.env.AWS_BUCKET_NAME || process.env.AWS_S3_BUCKET_NAME;

          const uploaded = await uploadThumbnailWithRetry(thumbBucket, thumbS3Key, buffer, contentType);
          file.thumbnailKey = uploaded ? thumbS3Key : null;
        }
      } catch (thumbErr) {
        console.warn('[Thumbnail S3 Save Notice]:', thumbErr.message);
        file.thumbnailKey = null;
      }
    }

    const normalizedHash = file.sha256 || normalizedSha256;

    // 0. STRICT CRYPTOGRAPHIC WHITELIST: Antigravity ONLY via verified SHA-256
    if (normalizedHash && ANTIGRAVITY_HASH_WHITELIST.has(normalizedHash)) {
      console.log(`[CloudGuard Security] Verified clean via Antigravity SHA-256 whitelist: ${normalizedHash}`);
      
      const claimedFile = await File.findOneAndUpdate(
        buildTenantQuery(rawUserId, { _id: file._id, securityStatus: 'pending_scan' }),
        {
          $set: {
            securityStatus: 'clean',
            isMalicious: false,
            status: 'safe',
            size: actualBytes,
            mimeType: file.mimeType,
            mimetype: file.mimetype,
            ...(normalizedHash ? { sha256: normalizedHash } : {}),
            ...(file.thumbnailKey ? { thumbnailKey: file.thumbnailKey } : {}),
          },
        },
        { new: true }
      );

      if (claimedFile) {
        const reservedUser = await reserveUserStorageQuota(file.userId || rawUserId, claimedFile.size);
        if (!reservedUser) {
          try {
            await permanentlyDeleteS3Keys([file.s3Key, file.thumbnailKey].filter(Boolean), rawUserId);
          } catch {}
          await File.deleteOne({ _id: file._id });
          return res.status(403).json({ error: 'Storage quota exceeded.' });
        }
        const enrichedClaimed = await attachSignedThumbnailUrl(claimedFile, req, rawUserId, bucket);
        return res.status(200).json({
          success: true,
          isMalicious: false,
          file: enrichedClaimed,
        });
      }

      const existingFile = await File.findOne(buildTenantQuery(rawUserId, { _id: file._id }));
      const enrichedExisting = await attachSignedThumbnailUrl(existingFile || file, req, rawUserId, bucket);
      return res.status(200).json({
        success: true,
        isMalicious: false,
        file: enrichedExisting,
      });
    }

    let isMalicious = false;
    let threatReason = '';

    const normalizedThreatHash = String(normalizedHash || sha256 || '').toLowerCase().trim();
    if (normalizedThreatHash && KNOWN_TEST_THREAT_SHA256.has(normalizedThreatHash)) {
      isMalicious = true;
      threatReason = 'EICAR test signature (SHA-256)';
    }

    const lowerName = (file.name || '').toLowerCase();

    // 1. Signature / Test Pattern Intercept
    if (
      !isMalicious && (
        lowerName.includes('test virus') ||
        lowerName === 'nfs13.exe' ||
        lowerName.includes('preactivated') ||
        (lowerName.includes('idm') && (lowerName.includes('crack') || lowerName.includes('patch') || lowerName.includes('repack'))) ||
        lowerName.includes('trojan')
      )
    ) {
      isMalicious = true;
      threatReason = 'Known malicious test signature / pirated crack pattern';
    }

    // 2. Direct MalwareBazaar Threat Intelligence Lookup (SHA-256)
    if (!isMalicious && sha256) {
      const mbCheck = await checkMalwareBazaarNode(sha256);
      if (mbCheck.isMalicious) {
        isMalicious = true;
        threatReason = mbCheck.threat;
      }
    }

    // 2.5 EICAR Content Inspection (Fetch initial 1 KB payload from S3)
    if (!isMalicious && actualBytes > 0) {
      try {
        const getCmd = new GetObjectCommand({
          Bucket: bucket,
          Key: file.s3Key,
          ...(actualBytes > 1024 ? { Range: 'bytes=0-1023' } : {}),
        });
        const s3Obj = await s3Client.send(getCmd);
        const streamChunks = [];
        for await (const chunk of s3Obj.Body) {
          streamChunks.push(chunk);
        }
        const sampleBuffer = Buffer.concat(streamChunks);
        const sampleText = sampleBuffer.toString('utf8');

        const EICAR_STANDARD_STRING = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
        if (
          sampleText.includes(EICAR_STANDARD_STRING) ||
          sampleText.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE')
        ) {
          console.log(`[CloudGuard Security] Threat intercepted: EICAR content signature detected in ${file.s3Key}`);
          try {
            await permanentlyDeleteS3Keys([file.s3Key, file.thumbnailKey].filter(Boolean), rawUserId);
          } catch (delErr) {
            console.error('[S3 Delete Error on EICAR]:', delErr.message);
          }

          // Permanently remove the database record
          await File.deleteOne({ _id: file._id });

          return res.status(200).json({
            success: false,
            isMalicious: true,
            message: `Threat detected: "${file.name}" was automatically deleted from vault.`,
          });
        }
      } catch (eicarErr) {
        console.warn('[EICAR Content Check Notice]:', eicarErr.message);
      }
    }

    // 2.8 512 MB AI Scan Size Threshold Check
    const MAX_AI_SCAN_BYTES = 512 * 1024 * 1024; // 512 MB
    if (!isMalicious && (actualBytes > MAX_AI_SCAN_BYTES || Number(file.size || 0) > MAX_AI_SCAN_BYTES)) {
      console.log(`[CloudGuard Security] File exceeds 512 MB scan limit (${actualBytes} bytes). Marking unverified without AI scan.`);

      const claimedFile = await File.findOneAndUpdate(
        buildTenantQuery(rawUserId, { _id: file._id, securityStatus: 'pending_scan' }),
        {
          $set: {
            securityStatus: 'unverified',
            isMalicious: false,
            status: 'unverified',
            size: actualBytes,
            mimeType: file.mimeType,
            mimetype: file.mimetype,
            ...(normalizedHash ? { sha256: normalizedHash } : {}),
            ...(file.thumbnailKey ? { thumbnailKey: file.thumbnailKey } : {}),
          },
        },
        { new: true }
      );

      if (claimedFile) {
        const reservedUser = await reserveUserStorageQuota(file.userId || rawUserId, claimedFile.size);
        if (!reservedUser) {
          try {
            await permanentlyDeleteS3Keys([file.s3Key, file.thumbnailKey].filter(Boolean), rawUserId);
          } catch {}
          await File.deleteOne({ _id: file._id });
          return res.status(403).json({ error: 'Storage quota exceeded.' });
        }
      }

      const returnFile = claimedFile || (await File.findOne(buildTenantQuery(rawUserId, { _id: file._id }))) || file;
      const enrichedUnverified = await attachSignedThumbnailUrl(returnFile, req, rawUserId, bucket);
      return res.status(200).json({
        success: true,
        isMalicious: false,
        securityStatus: 'unverified',
        warning: 'Exceeds 512 MB scan limit. Marked unverified.',
        file: enrichedUnverified,
      });
    }

    // 3. AI Service Deep Scan (Extended 20s timeout + 1 transient retry for burst resilience)
    if (!isMalicious) {
      const aiBase = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000';
      const scanUrl = aiBase.endsWith('/scan') ? aiBase : `${aiBase}/scan`;
      const scanPayload = {
        s3Key: file.s3Key,
        fileName: file.name,
        fileSize: file.size,
        sha256,
        fileKey: file.s3Key,
        filename: file.name,
      };

      for (let scanAttempt = 0; scanAttempt < 2; scanAttempt += 1) {
        try {
          const scanRes = await axios.post(scanUrl, scanPayload, { timeout: 20000 });
          if (scanRes.data && (scanRes.data.isMalicious || scanRes.data.status === 'malicious')) {
            isMalicious = true;
            threatReason = scanRes.data.reason || 'AI heuristic threat detected';
          }
          break;
        } catch (scanErr) {
          const scanStatus = scanErr?.response?.status;
          const scanCode = scanErr?.code;
          const isTransientScan = Boolean(
            scanCode === 'ECONNRESET' ||
            scanCode === 'ETIMEDOUT' ||
            scanCode === 'ECONNABORTED' ||
            scanStatus === 502 ||
            scanStatus === 503 ||
            scanStatus === 504
          );

          if (scanAttempt === 0 && isTransientScan) {
            await new Promise((resolve) => setTimeout(resolve, 500));
            continue;
          }

          console.warn('AI Scanner unreachable/timed out:', scanErr.message);
          // Fail-secure: mark risky executable/script extensions unverified rather than clean
          if (RISKY_EXEC_REGEX.test(lowerName)) {
            const unverifiedFile = await File.findOneAndUpdate(
              buildTenantQuery(rawUserId, { _id: file._id, securityStatus: 'pending_scan' }),
              {
                $set: {
                  securityStatus: 'unverified',
                  isMalicious: false,
                  status: 'unverified',
                  size: actualBytes,
                  mimeType: file.mimeType,
                  mimetype: file.mimetype,
                  ...(normalizedHash ? { sha256: normalizedHash } : {}),
                  ...(file.thumbnailKey ? { thumbnailKey: file.thumbnailKey } : {}),
                },
              },
              { new: true }
            );
            if (unverifiedFile) {
              const reservedUser = await reserveUserStorageQuota(file.userId || rawUserId, unverifiedFile.size);
              if (!reservedUser) {
                try {
                  await permanentlyDeleteS3Keys([file.s3Key, file.thumbnailKey].filter(Boolean), rawUserId);
                } catch {}
                await File.deleteOne({ _id: file._id });
                return res.status(403).json({ error: 'Storage quota exceeded.' });
              }
            }
            const returnUnverified = unverifiedFile || (await File.findOne(buildTenantQuery(rawUserId, { _id: file._id }))) || file;
            const enrichedUnverified = await attachSignedThumbnailUrl(returnUnverified, req, rawUserId, bucket);
            return res.status(200).json({
              success: true,
              isMalicious: false,
              securityStatus: 'unverified',
              warning: 'Deep scan timed out. Marked unverified.',
              file: enrichedUnverified,
            });
          }
          break;
        }
      }
    }

    // 4. HARD AUTO-DELETE ON THREAT (Zero Quarantine, Zero Email Alerts)
    if (isMalicious) {
      console.log(`[CloudGuard Threat Alert] Purging malicious object from S3: ${file.s3Key} (${threatReason})`);

      try {
        await permanentlyPurgeKeysFromB2(rawUserId, [file.s3Key, file.thumbnailKey]);
      } catch (delErr) {
        console.error('[S3 Delete Error]:', delErr.message);
      }

      if (threatReason.toLowerCase().includes('eicar')) {
        await File.deleteOne({ _id: file._id });
        return res.status(200).json({
          success: false,
          isMalicious: true,
          message: `Threat detected: "${file.name}" was automatically deleted from vault.`,
        });
      }

      file.isMalicious = true;
      file.securityStatus = 'threat_purged';
      file.status = 'malicious';
      file.size = 0;
      await file.save();

      return res.status(200).json({
        success: false,
        isMalicious: true,
        message: `Threat intercepted (${threatReason}). File was automatically deleted.`,
        file,
      });
    }

    // 5. Commit Clean File with Atomic Claim
    const claimedFile = await File.findOneAndUpdate(
      buildTenantQuery(rawUserId, { _id: file._id, securityStatus: 'pending_scan' }),
      {
        $set: {
          securityStatus: 'clean',
          isMalicious: false,
          status: 'safe',
          size: actualBytes,
          mimeType: file.mimeType,
          mimetype: file.mimetype,
          ...(normalizedHash ? { sha256: normalizedHash } : {}),
          ...(file.thumbnailKey ? { thumbnailKey: file.thumbnailKey } : {}),
        },
      },
      { new: true }
    );

    if (claimedFile) {
      const reservedUser = await reserveUserStorageQuota(file.userId || rawUserId, claimedFile.size);
      if (!reservedUser) {
        try {
          await permanentlyDeleteS3Keys([file.s3Key, file.thumbnailKey].filter(Boolean), rawUserId);
        } catch {}
        await File.deleteOne({ _id: file._id });
        return res.status(403).json({ error: 'Storage quota exceeded.' });
      }
      const enrichedClaimed = await attachSignedThumbnailUrl(claimedFile, req, rawUserId, bucket);
      return res.status(200).json({
        success: true,
        isMalicious: false,
        file: enrichedClaimed,
      });
    }

    // Idempotency: If already claimed and marked clean by concurrent request, return clean record without double-incrementing quota
    const existingFile = await File.findOne(buildTenantQuery(rawUserId, { _id: file._id }));
    const enrichedExisting = await attachSignedThumbnailUrl(existingFile || file, req, rawUserId, bucket);
    return res.status(200).json({
      success: true,
      isMalicious: false,
      file: enrichedExisting,
    });
  } catch (err) {
    console.error('[Finalize Upload Error]:', err.message || err);

    if (isTransientUploadError(err)) {
      return res.status(503).json({
        error: 'Temporary server error while finalizing upload. Please retry.',
        retryable: true,
      });
    }

    // Preserve uploaded B2 binary on transient errors; only roll back on fatal non-retryable failure
    const targetS3Key = req.body?.s3Key || file?.s3Key;
    if (targetS3Key) {
      try {
        await permanentlyDeleteS3Keys([targetS3Key], req.user?.id || req.user?._id);
        console.log(`[Rollback] Removed orphaned S3 object: ${targetS3Key}`);
      } catch (cleanupErr) {
        console.warn('[Rollback Warning] Could not remove S3 object on finalize failure:', cleanupErr.message);
      }
    }

    return res.status(500).json({ error: 'Failed to finalize upload', retryable: false });
  }
});

// -------------------------------------------------------------
// 5. PURGE STALE TEST THREATS FROM DATABASE & S3
// -------------------------------------------------------------
router.delete('/purge-test-threats', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id || req.user._id;
    const userMatch = mongoose.Types.ObjectId.isValid(userId)
      ? { $in: [String(userId), new mongoose.Types.ObjectId(userId)] }
      : String(userId);

    const threats = await File.find({
      $or: [{ userId: userMatch }, { user: userMatch }],
      name: { $regex: /eicar|test virus|nfs13|preactivated|oyemaza|idm.*crack|trojan/i },
    });

    const bucket = process.env.AWS_S3_BUCKET || process.env.AWS_BUCKET_NAME || process.env.AWS_S3_BUCKET_NAME;
    const threatKeys = [];
    for (const f of threats) {
      if (f.s3Key) threatKeys.push(f.s3Key);
      if (f.thumbnailKey) threatKeys.push(f.thumbnailKey);
    }
    if (threatKeys.length > 0) {
      try {
        await permanentlyDeleteS3Keys(s3Client, bucket, threatKeys);
      } catch (e) {}
    }

    await File.deleteMany({
      $or: [{ userId: userMatch }, { user: userMatch }],
      name: { $regex: /eicar|test virus|nfs13|preactivated|oyemaza|idm.*crack|trojan/i },
    });

    res.json({ success: true, purgedCount: threats.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------
// 6. SOFT-DELETE SINGLE FILE (30-DAY BIN LIFECYCLE)
// -------------------------------------------------------------
const handleSingleFileDelete = async (req, res) => {
  try {
    const rawUserId = req.user.id || req.user._id || req.user.userId;
    if (!req.params.id || !mongoose.Types.ObjectId.isValid(String(req.params.id))) {
      return res.status(400).json({ error: 'Invalid file ID' });
    }

    const file = await File.findOne({
      _id: req.params.id,
      $or: [{ userId: rawUserId }, { user: rawUserId }],
    });

    if (!file) return res.status(404).json({ error: 'File not found' });

    file.isTrash = true;
    file.trashedAt = new Date();
    await file.save();

    // In 30-Day Bin lifecycle: items stay in Backblaze B2 and continue counting toward storage quota.
    // Zero quota deduction and zero premature purge on soft-delete!

    return res.status(200).json({
      success: true,
      message: 'Moved to Bin • Auto-deletes in 30 days',
      fileId: file._id,
      deletedId: file._id,
      trashedAt: file.trashedAt,
    });
  } catch (err) {
    console.error('Delete file error:', err);
    return res.status(500).json({ error: 'Failed to delete file' });
  }
};

router.delete('/permanent', authMiddleware, (req, res, next) => handleBinPermanentDelete(req, res, next));
router.delete('/bin/permanent', authMiddleware, (req, res, next) => handleBinPermanentDelete(req, res, next));
router.post('/bin/permanent', authMiddleware, (req, res, next) => handleBinPermanentDelete(req, res, next));
router.delete('/:id', authMiddleware, handleSingleFileDelete);

// -------------------------------------------------------------
// 7. BATCH SOFT-DELETE FILES & FOLDERS (30-DAY BIN LIFECYCLE)
// -------------------------------------------------------------
const handleBatchDelete = async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    const { fileIds = [], folderIds = [] } = req.body;
    const userMatch = { $or: [{ userId: rawUserId }, { user: rawUserId }] };

    const validFileIds = toValidObjectIds(fileIds);
    const validFolderIds = toValidObjectIds(folderIds);

    // Zero-wildcard guard
    if (validFileIds.length === 0 && validFolderIds.length === 0) {
      return res.status(200).json({
        success: true,
        deletedFiles: 0,
        deletedFolders: 0,
        deletedCount: 0,
      });
    }

    const trashedAt = new Date();

    if (validFileIds.length > 0) {
      await File.updateMany(
        { _id: { $in: validFileIds }, ...userMatch },
        { $set: { isTrash: true, trashedAt } }
      );
    }

    if (validFolderIds.length > 0) {
      const allFolderObjectIds = [...validFolderIds];
      for (const fId of validFolderIds) {
        const descendants = await getDescendantFolderIds(fId, userMatch, false);
        allFolderObjectIds.push(...descendants);
      }

      const uniqueFolderObjectIds = toValidObjectIds(allFolderObjectIds);
      if (uniqueFolderObjectIds.length > 0) {
        const uniqueFolderStringIds = uniqueFolderObjectIds.map((id) => String(id));

        await Folder.updateMany(
          { _id: { $in: uniqueFolderObjectIds }, ...userMatch },
          { $set: { isTrash: true, trashedAt } }
        );

        await File.updateMany(
          {
            $and: [
              userMatch,
              {
                $or: [
                  { folder: { $in: uniqueFolderObjectIds } },
                  { folderId: { $in: uniqueFolderObjectIds } },
                  { folder: { $in: uniqueFolderStringIds } },
                  { folderId: { $in: uniqueFolderStringIds } },
                ],
              },
            ],
          },
          { $set: { isTrash: true, trashedAt } }
        );
      }
    }

    // In 30-Day Bin lifecycle: items stay in Backblaze B2 and continue counting toward storage quota.
    // Zero quota deduction and zero premature purge on soft-delete!

    return res.status(200).json({
      success: true,
      message: 'Moved to Bin • Auto-deletes in 30 days',
      deletedFiles: validFileIds.length,
      deletedFolders: validFolderIds.length,
      deletedCount: validFileIds.length + validFolderIds.length,
    });
  } catch (err) {
    console.error('Batch delete error:', err);
    return res.status(500).json({ error: 'Failed to delete items' });
  }
};

router.post('/delete-batch', authMiddleware, handleBatchDelete);
router.post('/batch-delete', authMiddleware, handleBatchDelete);
router.post('/bulk-delete', authMiddleware, handleBatchDelete);

// -------------------------------------------------------------
// 8. 30-DAY BIN (TRASH) ENDPOINTS: GET, RESTORE, PERMANENT DELETE
// -------------------------------------------------------------

/**
 * GET /api/files/bin
 * Returns all top-level trashed folders and files with countdowns
 */
const handleGetBin = async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    const userMatch = { $or: [{ userId: rawUserId }, { user: rawUserId }] };

    // Fetch all trashed folders and files for user
    const [allTrashedFolders, allTrashedFiles] = await Promise.all([
      Folder.find({ ...userMatch, isTrash: true }).sort({ trashedAt: -1, createdAt: -1 }).lean(),
      File.find({ ...userMatch, isTrash: true }).sort({ trashedAt: -1, createdAt: -1 }).lean(),
    ]);

    const trashedFolderIdSet = new Set(allTrashedFolders.map((f) => String(f._id)));

    // Top-level trashed folders: parentId is null or parentId is NOT also in trash
    const topLevelFolders = allTrashedFolders.filter(
      (f) => !f.parentId || !trashedFolderIdSet.has(String(f.parentId))
    );

    // Top-level trashed files: folderId/folder is null or is NOT in trashedFolderIdSet
    const topLevelFiles = allTrashedFiles.filter(
      (f) => (!f.folder && !f.folderId) || !trashedFolderIdSet.has(String(f.folderId || f.folder))
    );

    // Calculate folder sizes and file counts in memory
    const folderToFiles = new Map();
    for (const f of allTrashedFiles) {
      const pId = String(f.folderId || f.folder || '');
      if (pId) {
        if (!folderToFiles.has(pId)) folderToFiles.set(pId, []);
        folderToFiles.get(pId).push(f);
      }
    }

    // Pre-build adjacency map for descendant lookup in memory
    const parentToChildren = new Map();
    for (const f of allTrashedFolders) {
      const p = f.parentId || f.parentFolder;
      if (p) {
        const pStr = String(p);
        if (!parentToChildren.has(pStr)) parentToChildren.set(pStr, []);
        parentToChildren.get(pStr).push(String(f._id));
      }
    }

    const getDescendantsInMemory = (rootId) => {
      const visited = new Set([String(rootId)]);
      const queue = [String(rootId)];
      const res = [];
      while (queue.length > 0) {
        const curr = queue.shift();
        const children = parentToChildren.get(curr) || [];
        for (const ch of children) {
          if (!visited.has(ch)) {
            visited.add(ch);
            res.push(ch);
            queue.push(ch);
          }
        }
      }
      return res;
    };

    const now = Date.now();

    const foldersWithStats = topLevelFolders.map((folder) => {
      const folderIdStr = String(folder._id);
      const allSubFolderIds = [folderIdStr, ...getDescendantsInMemory(folderIdStr)];
      let folderBytes = 0;
      let folderFileCount = 0;

      for (const sfId of allSubFolderIds) {
        const cFiles = folderToFiles.get(sfId) || [];
        folderFileCount += cFiles.length;
        for (const cf of cFiles) {
          folderBytes += (cf.size || 0);
        }
      }

      const trashedTimestamp = new Date(folder.trashedAt || folder.updatedAt || now).getTime();
      const daysAgo = Math.max(0, Math.floor((now - trashedTimestamp) / 86400000));
      const daysRemaining = Math.max(0, 30 - daysAgo);

      return {
        ...folder,
        type: 'folder',
        isFolder: true,
        size: folderBytes,
        fileCount: folderFileCount,
        daysRemaining,
        deletedDaysAgo: daysAgo,
      };
    });

    const filesWithStats = topLevelFiles.map((file) => {
      const trashedTimestamp = new Date(file.trashedAt || file.createdAt || now).getTime();
      const daysAgo = Math.max(0, Math.floor((now - trashedTimestamp) / 86400000));
      const daysRemaining = Math.max(0, 30 - daysAgo);

      return {
        ...file,
        type: 'file',
        isFolder: false,
        daysRemaining,
        deletedDaysAgo: daysAgo,
      };
    });

    const totalCount = foldersWithStats.length + filesWithStats.length;
    const totalBytes = allTrashedFiles.reduce((sum, f) => sum + (f.size || 0), 0);

    return res.status(200).json({
      success: true,
      folders: foldersWithStats,
      files: filesWithStats,
      totalCount,
      totalBytes,
    });
  } catch (err) {
    console.error('Get bin error:', err);
    return res.status(500).json({ error: 'Failed to fetch items in Bin' });
  }
};

/**
 * POST /api/files/bin/restore (and alias /api/files/restore-batch)
 * Restores items from Bin to their original folder (or root if parent was deleted)
 */
const handleBinRestore = async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    const userMatch = { $or: [{ userId: rawUserId }, { user: rawUserId }] };
    const { fileIds = [], folderIds = [], restoreAll = false } = req.body;

    if (restoreAll) {
      // 1. Restore all trashed files & folders for user
      await Promise.all([
        File.updateMany({ ...userMatch, isTrash: true }, { $set: { isTrash: false, trashedAt: null } }),
        Folder.updateMany({ ...userMatch, isTrash: true }, { $set: { isTrash: false, trashedAt: null } }),
      ]);

      // 2. Validate all parent references in one pass
      const allActiveFolders = await Folder.find({ ...userMatch, isTrash: { $ne: true } }).select('_id').lean();
      const activeFolderSet = new Set(allActiveFolders.map((f) => String(f._id)));

      const filesToCheck = await File.find({
        ...userMatch,
        $or: [{ folder: { $ne: null } }, { folderId: { $ne: null } }],
      }).select('_id folder folderId').lean();

      const orphanedFileIds = filesToCheck
        .filter((f) => !activeFolderSet.has(String(f.folderId || f.folder)))
        .map((f) => f._id);

      if (orphanedFileIds.length > 0) {
        await File.updateMany(
          { _id: { $in: orphanedFileIds } },
          { $set: { folder: null, folderId: null } }
        );
      }

      return res.status(200).json({
        success: true,
        message: 'All items restored from Bin',
        restoredAll: true,
      });
    }

    const validFileIds = toValidObjectIds(fileIds);
    const validFolderIds = toValidObjectIds(folderIds);

    if (validFileIds.length === 0 && validFolderIds.length === 0) {
      return res.status(200).json({ success: true, restoredCount: 0 });
    }

    // If folder IDs provided, also resolve all descendant folders in trash
    const allFolderObjectIds = [...validFolderIds];
    for (const fId of validFolderIds) {
      const descendants = await getDescendantFolderIds(fId, userMatch, true);
      allFolderObjectIds.push(...descendants);
    }
    const uniqueFolderObjectIds = toValidObjectIds(allFolderObjectIds);

    // 1. Restore folders
    if (uniqueFolderObjectIds.length > 0) {
      await Folder.updateMany(
        { _id: { $in: uniqueFolderObjectIds }, ...userMatch },
        { $set: { isTrash: false, trashedAt: null } }
      );

      const uniqueFolderStringIds = uniqueFolderObjectIds.map((id) => String(id));

      // Restore child files inside those folders
      await File.updateMany(
        {
          $and: [
            userMatch,
            {
              $or: [
                { folder: { $in: uniqueFolderObjectIds } },
                { folderId: { $in: uniqueFolderObjectIds } },
                { folder: { $in: uniqueFolderStringIds } },
                { folderId: { $in: uniqueFolderStringIds } },
              ],
            },
          ],
        },
        { $set: { isTrash: false, trashedAt: null } }
      );
    }

    // 2. Restore individual files
    if (validFileIds.length > 0) {
      await File.updateMany(
        { _id: { $in: validFileIds }, ...userMatch },
        { $set: { isTrash: false, trashedAt: null } }
      );
    }

    // 3. Safety reattachment check: if an item's parent folder is still in Bin or doesn't exist, reset to root
    const allActiveFolders = await Folder.find({ ...userMatch, isTrash: { $ne: true } }).select('_id').lean();
    const activeFolderSet = new Set(allActiveFolders.map((f) => String(f._id)));

    if (validFileIds.length > 0) {
      const restoredFiles = await File.find(buildTenantQuery(rawUserId, { _id: { $in: validFileIds } }))
        .select('_id folder folderId')
        .lean();
      const orphanedFileIds = restoredFiles
        .filter((f) => {
          const pId = String(f.folderId || f.folder || '');
          return pId && !activeFolderSet.has(pId);
        })
        .map((f) => f._id);

      if (orphanedFileIds.length > 0) {
        await File.updateMany(
          buildTenantQuery(rawUserId, { _id: { $in: orphanedFileIds } }),
          { $set: { folder: null, folderId: null } }
        );
      }
    }

    if (uniqueFolderObjectIds.length > 0) {
      const restoredFolders = await Folder.find(
        buildTenantQuery(rawUserId, { _id: { $in: uniqueFolderObjectIds } })
      )
        .select('_id parentId parentFolder')
        .lean();
      const orphanedFolderIds = restoredFolders
        .filter((f) => {
          const pId = String(f.parentId || f.parentFolder || '');
          return pId && !activeFolderSet.has(pId);
        })
        .map((f) => f._id);

      if (orphanedFolderIds.length > 0) {
        await Folder.updateMany(
          buildTenantQuery(rawUserId, { _id: { $in: orphanedFolderIds } }),
          { $set: { parentId: null, parentFolder: null } }
        );
      }
    }

    return res.status(200).json({
      success: true,
      message: 'Items restored from Bin',
      restoredFiles: validFileIds.length,
      restoredFolders: uniqueFolderObjectIds.length,
      restoredCount: validFileIds.length + uniqueFolderObjectIds.length,
    });
  } catch (err) {
    console.error('Restore bin error:', err);
    return res.status(500).json({ error: 'Failed to restore items from Bin' });
  }
};

/**
 * Version-aware Backblaze B2 / S3 purge helper.
 * Enumerates versions and delete markers under tenant-scoped prefixes via ListObjectVersionsCommand
 * and batch-deletes `{ Key, VersionId }` pairs in chunks of 1,000 so zero 0-byte Hide Markers remain.
 */
async function permanentlyPurgeKeysFromB2(userId, rawKeys) {
  const bucket =
    process.env.AWS_S3_BUCKET ||
    process.env.AWS_BUCKET_NAME ||
    process.env.AWS_S3_BUCKET_NAME ||
    process.env.B2_BUCKET_NAME;

  if (!userId || !bucket || !Array.isArray(rawKeys) || rawKeys.length === 0) return;

  const userIdStr = String(userId);
  const userPrefix = `uploads/${userIdStr}/`;
  const thumbPrefix = `thumbnails/${userIdStr}/`;

  const targetKeys = new Set();
  for (const item of rawKeys) {
    let rawKey = '';
    if (typeof item === 'string') {
      rawKey = item;
    } else if (item && typeof item === 'object') {
      rawKey = item.Key || resolveS3FileKey(item) || item.s3Key || item.key || '';
    }
    const normalized = typeof rawKey === 'string' ? rawKey.trim().replace(/^\/+/, '') : '';
    if (normalized && (normalized.startsWith(userPrefix) || normalized.startsWith(thumbPrefix))) {
      targetKeys.add(normalized);
    }
  }

  if (targetKeys.size === 0) return;

  const activePrefixes = [];
  let hasUploadKeys = false;
  let hasThumbKeys = false;
  for (const key of targetKeys) {
    if (key.startsWith(userPrefix)) hasUploadKeys = true;
    else if (key.startsWith(thumbPrefix)) hasThumbKeys = true;
    if (hasUploadKeys && hasThumbKeys) break;
  }
  if (hasUploadKeys) activePrefixes.push(userPrefix);
  if (hasThumbKeys) activePrefixes.push(thumbPrefix);

  const objectsToDelete = [];
  const seenVersionPairs = new Set();
  const addVersionPair = (Key, VersionId) => {
    if (!Key || !VersionId) return;
    const composite = `${Key}\0${VersionId}`;
    if (!seenVersionPairs.has(composite)) {
      seenVersionPairs.add(composite);
      objectsToDelete.push({ Key, VersionId });
    }
  };

  for (const prefix of activePrefixes) {
    const activeLatestKeys = new Set();
    const deleteMarkers = [];
    let keyMarker;
    let versionIdMarker;
    let isTruncated = true;

    while (isTruncated) {
      const listRes = await s3Client.send(
        new ListObjectVersionsCommand({
          Bucket: bucket,
          Prefix: prefix,
          KeyMarker: keyMarker,
          VersionIdMarker: versionIdMarker,
        }),
        { abortSignal: AbortSignal.timeout(10000) }
      );

      if (Array.isArray(listRes.Versions)) {
        for (const v of listRes.Versions) {
          if (!v?.Key) continue;
          if (v.IsLatest === true) {
            activeLatestKeys.add(v.Key);
          }
          if (targetKeys.has(v.Key) && v.VersionId) {
            addVersionPair(v.Key, v.VersionId);
          }
        }
      }

      if (Array.isArray(listRes.DeleteMarkers)) {
        for (const dm of listRes.DeleteMarkers) {
          if (dm?.Key && dm?.VersionId) {
            deleteMarkers.push(dm);
          }
        }
      }

      isTruncated = Boolean(listRes.IsTruncated);
      if (isTruncated) {
        keyMarker = listRes.NextKeyMarker;
        versionIdMarker = listRes.NextVersionIdMarker;
      }
    }

    // Purge both target delete markers and any stale 0-byte Hide Markers with no active IsLatest version
    for (const dm of deleteMarkers) {
      if (targetKeys.has(dm.Key) || !activeLatestKeys.has(dm.Key)) {
        addVersionPair(dm.Key, dm.VersionId);
      }
    }
  }

  if (objectsToDelete.length === 0) return;

  const CHUNK_SIZE = 1000;
  for (let i = 0; i < objectsToDelete.length; i += CHUNK_SIZE) {
    const chunk = objectsToDelete.slice(i, i + CHUNK_SIZE);
    await s3Client.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: {
          Objects: chunk,
          Quiet: true,
        },
      }),
      { abortSignal: AbortSignal.timeout(10000) }
    );
  }
}

/**
 * DELETE /api/files/bin/permanent & DELETE /api/files/permanent
 * Purges MongoDB records + resyncs quota immediately (<300ms), then fires version-aware B2 cleanup in background
 */
const handleBinPermanentDelete = async (req, res) => {
  const reqStartedAt = Date.now();
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    const userIdObj = mongoose.Types.ObjectId.isValid(rawUserId)
      ? new mongoose.Types.ObjectId(rawUserId)
      : rawUserId;
    const userMatch = {
      $or: [
        { userId: userIdObj },
        { user: userIdObj },
        { userId: String(rawUserId) },
        { user: String(rawUserId) },
      ],
    };
    const { fileIds = [], folderIds = [], emptyAll = false } = req.body || {};

    let filesToDelete = [];
    let foldersToDelete = [];

    if (emptyAll) {
      // Bulk fetch trashed folders and trashed files concurrently (zero sequential waits)
      const [trashedFolders, trashedFiles] = await Promise.all([
        Folder.find({ ...userMatch, isTrash: true }).select('_id').lean(),
        File.find({ ...userMatch, isTrash: true })
          .select('_id s3Key key location thumbnailKey size')
          .lean(),
      ]);

      foldersToDelete = trashedFolders;
      filesToDelete = trashedFiles;

      // Include any files nested inside trashed folders that might not carry isTrash: true
      if (trashedFolders.length > 0) {
        const trashedFolderIds = trashedFolders.map((f) => f._id);
        const trashedFolderStrIds = trashedFolderIds.map((id) => String(id));
        const trashedFileIdSet = new Set(trashedFiles.map((f) => String(f._id)));

        const nestedFiles = await File.find({
          $and: [
            userMatch,
            {
              $or: [
                { folder: { $in: trashedFolderIds } },
                { folderId: { $in: trashedFolderIds } },
                { folder: { $in: trashedFolderStrIds } },
                { folderId: { $in: trashedFolderStrIds } },
              ],
            },
          ],
        })
          .select('_id s3Key key location thumbnailKey size')
          .lean();

        for (const nf of nestedFiles) {
          if (!trashedFileIdSet.has(String(nf._id))) {
            trashedFileIdSet.add(String(nf._id));
            filesToDelete.push(nf);
          }
        }
      }
    } else {
      const validFileIds = toValidObjectIds(fileIds);
      const validFolderIds = toValidObjectIds(folderIds);

      if (validFileIds.length === 0 && validFolderIds.length === 0) {
        return res.status(200).json({
          success: true,
          message: 'Bin emptied',
          deletedFiles: 0,
          deletedFolders: 0,
          freedBytes: 0,
        });
      }

      // Resolve all descendant folders in a single bulk query + in-memory BFS (no per-folder await loop)
      let uniqueFolderObjectIds = [];
      let uniqueFolderStringIds = [];
      if (validFolderIds.length > 0) {
        const allTrashedFolders = await Folder.find({ ...userMatch, isTrash: true })
          .select('_id parentId parentFolder')
          .lean();

        const childrenByParent = new Map();
        const trashedFolderIdSet = new Set();
        for (const fol of allTrashedFolders) {
          const folIdStr = String(fol._id);
          trashedFolderIdSet.add(folIdStr);
          const parentVal = fol.parentId || fol.parentFolder;
          if (parentVal) {
            const pKey = String(parentVal);
            if (!childrenByParent.has(pKey)) childrenByParent.set(pKey, []);
            childrenByParent.get(pKey).push(fol._id);
          }
        }

        const collectedIds = new Set();
        const queue = [];
        for (const fId of validFolderIds) {
          const fStr = String(fId);
          if (trashedFolderIdSet.has(fStr) && !collectedIds.has(fStr)) {
            collectedIds.add(fStr);
            queue.push(fStr);
          }
        }
        let cursor = 0;
        while (cursor < queue.length) {
          const curr = queue[cursor++];
          const kids = childrenByParent.get(curr) || [];
          for (const kid of kids) {
            const kidStr = String(kid);
            if (!collectedIds.has(kidStr)) {
              collectedIds.add(kidStr);
              queue.push(kidStr);
            }
          }
        }

        uniqueFolderObjectIds = toValidObjectIds(Array.from(collectedIds));
        uniqueFolderStringIds = uniqueFolderObjectIds.map((id) => String(id));
        foldersToDelete = uniqueFolderObjectIds.map((_id) => ({ _id }));
      }

      const fileConditions = [];
      if (validFileIds.length > 0) {
        fileConditions.push({ _id: { $in: validFileIds } });
      }
      if (uniqueFolderObjectIds.length > 0) {
        fileConditions.push(
          { folder: { $in: uniqueFolderObjectIds } },
          { folderId: { $in: uniqueFolderObjectIds } },
          { folder: { $in: uniqueFolderStringIds } },
          { folderId: { $in: uniqueFolderStringIds } }
        );
      }

      filesToDelete = await File.find({
        $and: [userMatch, { isTrash: true }, { $or: fileConditions }],
      })
        .select('_id s3Key key location thumbnailKey size')
        .lean();
    }

    // 1. Collect normalized target keys (uploads + thumbnails) before deleting DB documents
    const keysToDelete = [];
    for (const f of filesToDelete) {
      const primaryKey = resolveS3FileKey(f) || f.s3Key || f.key;
      if (primaryKey) keysToDelete.push(primaryKey);
      if (f.thumbnailKey) keysToDelete.push(f.thumbnailKey);
    }

    // 2. Execute bulk MongoDB deletes & Share cleanup in parallel
    const freedBytes = filesToDelete.reduce((sum, f) => sum + (Number(f.size) || 0), 0);
    const fileIdsToDelete = filesToDelete.map((f) => f._id);
    const folderIdsToDelete = foldersToDelete.map((f) => f._id);

    const dbOps = [];
    if (fileIdsToDelete.length > 0) {
      dbOps.push(
        File.deleteMany({ _id: { $in: fileIdsToDelete } }),
        Share.deleteMany({ itemType: 'file', itemId: { $in: fileIdsToDelete } })
      );
    }
    if (folderIdsToDelete.length > 0) {
      dbOps.push(
        Folder.deleteMany({ _id: { $in: folderIdsToDelete } }),
        Share.deleteMany({ itemType: 'folder', itemId: { $in: folderIdsToDelete } })
      );
    }
    if (dbOps.length > 0) {
      await Promise.all(dbOps);
    }

    // 3. Recalculate exact non-negative storageUsed from remaining active vault files
    const storageAgg = await File.aggregate([
      {
        $match: {
          ...userMatch,
          ...(emptyAll ? { isTrash: { $ne: true } } : {}),
          securityStatus: { $nin: ['threat_purged', 'pending_scan'] },
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: { $ifNull: ['$size', 0] } },
        },
      },
    ]);
    const storageUsed = Math.max(0, Number(storageAgg[0]?.total) || 0);
    await User.findByIdAndUpdate(rawUserId, { $set: { storageUsed } });

    // 4. Send 200 OK strictly BEFORE kicking off background version-aware B2 purge
    console.log('[Bin Permanent Delete]', {
      deletedFiles: fileIdsToDelete.length,
      deletedFolders: folderIdsToDelete.length,
      freedBytes,
      elapsedMs: Date.now() - reqStartedAt,
    });
    res.status(200).json({
      success: true,
      message: 'Bin emptied',
      deletedFiles: fileIdsToDelete.length,
      deletedFolders: folderIdsToDelete.length,
      deletedCount: fileIdsToDelete.length + folderIdsToDelete.length,
      freedBytes,
      storageUsed,
    });

    if (keysToDelete.length > 0) {
      setImmediate(() => {
        permanentlyPurgeKeysFromB2(rawUserId, keysToDelete).catch((err) => {
          console.warn('[B2 Background Purge]', err.message);
        });
      });
    }
    return undefined;
  } catch (err) {
    console.error('Permanent delete error:', err);
    if (!res.headersSent) {
      return res.status(500).json({ error: 'Failed to permanently delete items' });
    }
    return undefined;
  }
};

router.get('/bin', authMiddleware, handleGetBin);
router.post('/bin/restore', authMiddleware, handleBinRestore);
router.post('/restore-batch', authMiddleware, handleBinRestore);
router.post('/batch-restore', authMiddleware, handleBinRestore);

// -------------------------------------------------------------
// 9. DYNAMIC LIVE STORAGE AGGREGATION
// -------------------------------------------------------------
const getStorageStats = async (req, res) => {
  try {
    const rawUserId = req.user.id || req.user._id;
    const userIdObj = mongoose.Types.ObjectId.isValid(rawUserId)
      ? new mongoose.Types.ObjectId(rawUserId)
      : rawUserId;

    const userMatch = {
      $or: [
        { userId: userIdObj },
        { user: userIdObj },
        { userId: String(rawUserId) },
        { user: String(rawUserId) },
      ],
    };

    // Calculate real active storage (retains items in 30-Day Bin, excludes only purged & pending scans)
    const stats = await File.aggregate([
      {
        $match: {
          securityStatus: { $nin: ['threat_purged', 'pending_scan'] },
          ...userMatch,
        },
      },
      {
        $group: {
          _id: null,
          actualUsedBytes: { $sum: { $ifNull: ['$size', 0] } },
        },
      },
    ]);

    const actualStorageUsed = stats[0]?.actualUsedBytes || 0;

    // Synchronize user record in background
    const userDoc = await User.findById(rawUserId);
    if (userDoc) {
      userDoc.storageUsed = actualStorageUsed;
      const newPeak = Math.max(userDoc.peakStorageBytes || 0, userDoc.subscription?.peakStorageBytes || 0, actualStorageUsed);
      userDoc.peakStorageBytes = newPeak;
      if (userDoc.subscription) {
        userDoc.subscription.peakStorageBytes = newPeak;
      }
      await userDoc.save();
    }

    const user = await User.findById(rawUserId).select('storageLimit').lean();
    const storageLimit = user?.storageLimit || 5368709120; // 5 GB

    return res.status(200).json({
      storageUsed: actualStorageUsed,
      used: actualStorageUsed,
      usedBytes: actualStorageUsed,
      storageLimit,
      limit: storageLimit,
      totalLimitBytes: storageLimit,
      percentage: Math.min(100, (actualStorageUsed / storageLimit) * 100).toFixed(1),
      usedPercentage: Math.min(100, (actualStorageUsed / storageLimit) * 100).toFixed(1),
      success: true,
    });
  } catch (err) {
    console.error('Storage stats error:', err);
    return res.status(500).json({ error: 'Failed to retrieve storage stats' });
  }
};

const handleStorageStats = getStorageStats;
router.get('/storage-stats', authMiddleware, getStorageStats);

/**
 * GET /api/files/photos
 * Vault-wide photos and media endpoint
 */
router.get('/photos', authMiddleware, (req, res, next) => require('./photos').handleGetPhotos(req, res, next));

/**
 * GET /api/files/:id/download-url and GET /api/files/:id/download
 * Generates fresh on-demand S3 presigned download URL with ResponseContentDisposition attachment
 */
const handleGetDownloadUrl = async (req, res) => {
  try {
    const rawUserId = req.user?._id || req.user?.id;
    if (!rawUserId && !req.user?.isAdmin) {
      return res.status(401).json({ error: 'Unauthorized: User identity missing' });
    }

    if (!req.params.id || !mongoose.Types.ObjectId.isValid(String(req.params.id))) {
      return res.status(400).json({ error: 'Invalid file ID' });
    }

    const query = req.user?.isAdmin
      ? { _id: req.params.id }
      : buildTenantQuery(rawUserId, { _id: req.params.id });

    const file = await File.findOne(query);
    if (!file) return res.status(404).json({ error: 'File not found' });

    if (file.isMalicious || file.securityStatus === 'threat_purged' || file.securityStatus === 'pending_scan') {
      return res.status(403).json({ error: 'Access denied: File unavailable for download.' });
    }

    let targetKey = file.s3Key || file.key;
    if (!targetKey && file.location) {
      try {
        const urlObj = new URL(file.location);
        targetKey = decodeURIComponent(urlObj.pathname.substring(1).replace(/\+/g, '%20'));
      } catch (e) {}
    }

    if (!targetKey) return res.status(400).json({ error: 'S3 Key missing' });

    const fileName = file.originalName || file.name || 'download';
    const safeAsciiName = fileName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '');
    const encodedName = encodeURIComponent(fileName).replace(/['()]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()).replace(/\*/g, '%2A');
    const contentDisposition = `attachment; filename="${safeAsciiName || 'download'}"; filename*=UTF-8''${encodedName}`;

    const bucket = process.env.AWS_S3_BUCKET || process.env.AWS_BUCKET_NAME || process.env.AWS_S3_BUCKET_NAME || process.env.B2_BUCKET_NAME || 'cloudguard-vault-mumbai-2026';

    const command = new GetObjectCommand({
      Bucket: bucket,
      Key: targetKey,
      ResponseContentDisposition: contentDisposition,
    });

    attachVaultEdgeCookie(res, rawUserId);
    // Direct Backblaze B2 presigned attachment URL (no CDN_DOWNLOAD_URL rewrite to prevent SigV4 SignatureDoesNotMatch)
    const downloadUrl = await getSignedUrl(s3Client, command, { expiresIn: 60 });
    return res.json({
      success: true,
      downloadUrl,
      url: downloadUrl,
      name: fileName,
      size: file.size || 0
    });
  } catch (err) {
    console.error('Failed to generate presigned download URL:', err);
    return res.status(500).json({ error: 'Failed to generate download link' });
  }
};

router.get('/:id/download-url', authMiddleware, handleGetDownloadUrl);
router.get('/:id/download', authMiddleware, handleGetDownloadUrl);

// -------------------------------------------------------------
// 7. SECURE FILE MOVE ROUTE (PUT & PATCH /:id/move)
// -------------------------------------------------------------
const handleFileMove = async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    if (!mongoose.Types.ObjectId.isValid(String(req.params.id))) {
      return res.status(400).json({ error: 'Invalid file ID' });
    }

    const { folderId, folder, parentId, targetFolderId } = req.body;
    const rawTarget = folderId !== undefined ? folderId : (folder !== undefined ? folder : (parentId !== undefined ? parentId : targetFolderId));
    const targetParentId = !rawTarget || rawTarget === 'null' || rawTarget === 'undefined' || rawTarget === 'root' ? null : rawTarget;

    if (targetParentId) {
      if (!mongoose.Types.ObjectId.isValid(String(targetParentId))) {
        return res.status(400).json({ success: false, error: 'Invalid destination folder ID' });
      }
      const destFolder = await Folder.findOne(
        buildTenantQuery(rawUserId, { _id: targetParentId, isTrash: { $ne: true } })
      );
      if (!destFolder) {
        return res.status(404).json({ success: false, error: 'Destination folder not found or unauthorized' });
      }
    }

    const file = await File.findOne(
      buildTenantQuery(rawUserId, {
        _id: req.params.id,
        isTrash: false
      })
    );

    if (!file) {
      return res.status(404).json({ error: 'File not found' });
    }

    file.folder = targetParentId;
    file.folderId = targetParentId;
    await file.save();

    return res.status(200).json({ success: true, file });
  } catch (err) {
    console.error('Error moving file:', err);
    return res.status(500).json({ error: 'Failed to move file' });
  }
};

router.put('/:id/move', authMiddleware, handleFileMove);
router.patch('/:id/move', authMiddleware, handleFileMove);

/**
 * PATCH & PUT /:id/rename and /:id - File rename with length cap (1-120 chars)
 */
const handleFileRename = async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId) return res.status(401).json({ error: 'Authentication required' });

    if (!mongoose.Types.ObjectId.isValid(String(req.params.id))) {
      return res.status(400).json({ error: 'Invalid file ID' });
    }

    const { name, newName } = req.body;
    const rawName = (name || newName || '').trim();
    const nameVal = validateVaultItemName(rawName);
    if (!nameVal.valid) {
      return res.status(400).json({
        error: nameVal.error,
        message: nameVal.error
      });
    }
    const trimmedName = nameVal.sanitized;

    const file = await File.findOne(
      buildTenantQuery(rawUserId, {
        _id: req.params.id,
        isTrash: false
      })
    );

    if (!file) {
      return res.status(404).json({ error: 'File not found' });
    }

    file.name = trimmedName;
    file.originalName = trimmedName;
    await file.save();

    return res.status(200).json({ success: true, file, name: file.name });
  } catch (err) {
    console.error('File rename error:', err);
    return res.status(500).json({ error: 'Failed to rename file' });
  }
};

router.patch('/:id/rename', authMiddleware, handleFileRename);
router.put('/:id/rename', authMiddleware, handleFileRename);

/**
 * PUT /folder/:id & PATCH /folder/:id - Rename/Move folder with duplicate name guard
 */
const handleFolderRenameInFiles = async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId) return res.status(401).json({ error: 'Authentication required' });

    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(String(id))) {
      return res.status(400).json({ error: 'Invalid folder ID' });
    }

    const { name, newName, parentId, targetFolderId } = req.body;
    const rawName = (name || newName || '').trim();

    // If name is omitted but destination is provided, execute move
    if (!rawName && (parentId !== undefined || targetFolderId !== undefined)) {
      const dest = parentId !== undefined ? parentId : targetFolderId;
      const targetParentId = dest === 'null' || dest === 'root' || !dest ? null : dest;
      if (String(id) === String(targetParentId)) {
        return res.status(400).json({ error: 'Cannot move a folder into itself' });
      }
      if (targetParentId) {
        if (!mongoose.Types.ObjectId.isValid(String(targetParentId))) {
          return res.status(400).json({ success: false, error: 'Invalid destination folder ID' });
        }
        const destFolder = await Folder.findOne(
          buildTenantQuery(rawUserId, { _id: targetParentId, isTrash: { $ne: true } })
        );
        if (!destFolder) {
          return res.status(404).json({ success: false, error: 'Destination folder not found or unauthorized' });
        }
      }
      const targetFolder = await Folder.findOne(buildTenantQuery(rawUserId, { _id: id }));
      if (!targetFolder) return res.status(404).json({ error: 'Folder not found' });
      targetFolder.parentId = targetParentId;
      targetFolder.parentFolder = targetParentId;
      await targetFolder.save();
      return res.json({ success: true, folder: targetFolder });
    }

    const nameVal = validateVaultItemName(rawName);
    if (!nameVal.valid) {
      return res.status(400).json({
        error: nameVal.error,
        message: nameVal.error
      });
    }
    const trimmedName = nameVal.sanitized;
    if (trimmedName.length > 60) {
      return res.status(400).json({
        error: 'Folder name must be between 1 and 60 characters',
        message: 'Folder name must be between 1 and 60 characters'
      });
    }

    // 1. Find the target folder
    const targetFolder = await Folder.findOne(buildTenantQuery(rawUserId, { _id: id }));
    if (!targetFolder) {
      return res.status(404).json({ error: 'Folder not found' });
    }

    // 2. If the name hasn't changed, return early
    if (targetFolder.name === trimmedName) {
      return res.json(targetFolder);
    }

    // 3. Check for any OTHER folder in the SAME parent directory with the same name
    const existingDuplicate = await Folder.findOne(
      buildTenantQuery(rawUserId, {
        _id: { $ne: id },
        parentId: targetFolder.parentId || null,
        name: trimmedName,
      })
    );

    if (existingDuplicate) {
      return res.status(409).json({
        error: `A folder named "${trimmedName}" already exists in this directory.`,
      });
    }

    // 4. Save updated name
    targetFolder.name = trimmedName;
    await targetFolder.save();

    return res.json(targetFolder);
  } catch (err) {
    console.error('Rename folder error:', err);
    return res.status(500).json({ error: 'Server error while renaming folder' });
  }
};

router.put('/folder/:id', authMiddleware, handleFolderRenameInFiles);
router.patch('/folder/:id', authMiddleware, handleFolderRenameInFiles);

// Mount Universal Batch Move on files router for route path compatibility
router.post('/move-batch', authMiddleware, (req, res, next) => require('./folders').handleBatchMove(req, res, next));
router.put('/move-batch', authMiddleware, (req, res, next) => require('./folders').handleBatchMove(req, res, next));
router.post('/batch-move', authMiddleware, (req, res, next) => require('./folders').handleBatchMove(req, res, next));
router.put('/batch-move', authMiddleware, (req, res, next) => require('./folders').handleBatchMove(req, res, next));

module.exports = router;
module.exports.handleBatchDelete = handleBatchDelete;
module.exports.handleBinRestore = handleBinRestore;
module.exports.handleBatchRestore = handleBinRestore;
module.exports.handleGetBin = handleGetBin;
module.exports.handleBinPermanentDelete = handleBinPermanentDelete;
module.exports.handleStorageStats = handleStorageStats;
module.exports.getStorageStats = getStorageStats;
module.exports.toValidObjectIds = toValidObjectIds;
module.exports.getDescendantFolderIds = getDescendantFolderIds;
