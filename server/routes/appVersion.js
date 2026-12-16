const express = require('express');
const path = require('path');
const { S3Client, HeadObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { apiLimiter } = require('../middleware/rateLimiter');
const { applyCdnToUrl } = require('../utils/cdnHelper');

const router = express.Router();

const METADATA_CACHE_TTL_MS = 5 * 60 * 1000;
const PRESIGNED_APK_EXPIRY_SECONDS = 24 * 60 * 60;
const apkMetadataCache = new Map();

const s3Client = new S3Client({
  region: process.env.AWS_REGION || 'eu-central-003',
  ...(process.env.AWS_ENDPOINT ? { endpoint: process.env.AWS_ENDPOINT } : {}),
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
  },
});

/**
 * Format exact byte size into a readable APK size string (e.g. "54.9 MB", "1.02 GB").
 */
function formatApkSize(bytes) {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return '54.9 MB';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  const mb = num / (1024 * 1024);
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(2)} GB`;
  }
  return `${mb.toFixed(1)} MB`;
}

function getBucketName() {
  return (
    process.env.AWS_S3_BUCKET ||
    process.env.AWS_BUCKET_NAME ||
    process.env.AWS_S3_BUCKET_NAME ||
    ''
  );
}

function getApkKey() {
  return process.env.APP_ANDROID_APK_KEY || 'releases/CloudGuard-v1.0.0.apk';
}

async function buildAndroidInstallUrl(apkKey, bucketName) {
  if (process.env.APP_ANDROID_APK_URL) {
    return process.env.APP_ANDROID_APK_URL;
  }

  const cleanKey = apkKey.replace(/^\/+/, '');
  const fileName = path.basename(cleanKey) || 'CloudGuard.apk';

  if (bucketName && process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) {
    const command = new GetObjectCommand({
      Bucket: bucketName,
      Key: cleanKey,
      ResponseContentType: 'application/vnd.android.package-archive',
      ResponseContentDisposition: `attachment; filename="${fileName}"`,
    });
    const signedUrl = await getSignedUrl(s3Client, command, {
      expiresIn: PRESIGNED_APK_EXPIRY_SECONDS,
    });
    return process.env.CDN_DOWNLOAD_URL ? applyCdnToUrl(signedUrl) : signedUrl;
  }

  const cdnBase = (process.env.CDN_DOWNLOAD_URL || 'https://files.cloudguard.site').replace(/\/$/, '');
  return `${cdnBase}/${cleanKey}`;
}

async function resolveAndroidMetadata({ bypassCache = false } = {}) {
  const apkKey = getApkKey();
  const bucketName = getBucketName();
  const now = Date.now();

  if (!bypassCache) {
    const cached = apkMetadataCache.get(apkKey);
    if (cached && now - cached.cachedAt < METADATA_CACHE_TTL_MS) {
      return cached.android;
    }
  }

  let head = null;
  if (bucketName && process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) {
    try {
      head = await s3Client.send(
        new HeadObjectCommand({
          Bucket: bucketName,
          Key: apkKey.replace(/^\/+/, ''),
        })
      );
    } catch (err) {
      console.warn(`[AppVersion] HeadObjectCommand failed for ${apkKey}:`, err?.message || err);
    }
  }

  const envSize = process.env.APP_ANDROID_SIZE;
  const fileSize =
    envSize && envSize.toLowerCase() !== 'auto'
      ? envSize
      : head?.ContentLength
      ? formatApkSize(head.ContentLength)
      : '54.9 MB';

  const releasedAt =
    process.env.APP_ANDROID_RELEASED_AT ||
    (head?.LastModified
      ? new Date(head.LastModified).toISOString().slice(0, 10)
      : '2026-12-16');

  const sha256 =
    process.env.APP_ANDROID_SHA256 ||
    head?.Metadata?.sha256 ||
    '';

  let installUrl;
  try {
    installUrl = await buildAndroidInstallUrl(apkKey, bucketName);
  } catch (err) {
    console.warn(`[AppVersion] Signed APK URL generation failed for ${apkKey}:`, err?.message || err);
    const cdnBase = (process.env.CDN_DOWNLOAD_URL || 'https://files.cloudguard.site').replace(/\/$/, '');
    installUrl = `${cdnBase}/${apkKey.replace(/^\/+/, '')}`;
  }

  const android = {
    latestVersion: process.env.APP_ANDROID_VERSION || '1.0.0',
    minSupportedVersion: process.env.APP_ANDROID_MIN_VERSION || '1.0.0',
    forceUpdate: process.env.APP_ANDROID_FORCE_UPDATE === 'true',
    installUrl,
    fileSize,
    sha256,
    releasedAt,
  };

  apkMetadataCache.set(apkKey, { android, cachedAt: now });
  return android;
}

/**
 * Public Android release metadata & release notes endpoint.
 * Intentionally unauthenticated so `/download` and in-app update checks
 * work cleanly before and after login.
 */
router.get('/version', apiLimiter, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const bypassCache = String(req.query.refresh || '') === '1';
    const android = await resolveAndroidMetadata({ bypassCache });
    res.json({
      android,
      releaseNotes: [
        '120Hz smooth scrolling & Google Photos-style media scrubber',
        'Encrypted AES-256 vault with 3-gate AI malware scanning',
        'Instant media streaming & background file transfers',
      ],
    });
  } catch (err) {
    console.error('[AppVersion] Unexpected error in GET /version:', err?.message || err);
    res.status(500).json({ error: 'Unable to fetch Android release metadata' });
  }
});

/**
 * Direct non-expiring Android APK download redirector.
 */
router.get('/download/android', apiLimiter, async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const apkKey = getApkKey();
    const bucketName = getBucketName();
    const installUrl = await buildAndroidInstallUrl(apkKey, bucketName);
    return res.redirect(302, installUrl);
  } catch (err) {
    console.error('[AppVersion] Error in GET /download/android:', err?.message || err);
    return res.status(500).json({ error: 'Unable to generate APK download link' });
  }
});

module.exports = router;
