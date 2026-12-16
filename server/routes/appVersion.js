const express = require('express');
const { apiLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

/**
 * Public Android release metadata & release notes endpoint.
 * Intentionally unauthenticated so `/download` and in-app update checks
 * work cleanly before and after login.
 */
router.get('/version', apiLimiter, (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    android: {
      latestVersion: process.env.APP_ANDROID_VERSION || '1.0.0',
      minSupportedVersion: process.env.APP_ANDROID_MIN_VERSION || '1.0.0',
      forceUpdate: process.env.APP_ANDROID_FORCE_UPDATE === 'true',
      installUrl:
        process.env.APP_ANDROID_APK_URL ||
        'https://files.cloudguard.site/releases/cloudguard-v1.0.0.apk',
      fileSize: process.env.APP_ANDROID_SIZE || '25 MB',
      sha256: process.env.APP_ANDROID_SHA256 || '',
      releasedAt: process.env.APP_ANDROID_RELEASED_AT || '2026-12-16',
    },
    releaseNotes: [
      '120Hz smooth scrolling & Google Photos-style media scrubber',
      'Encrypted AES-256 vault with 3-gate AI malware scanning',
      'Instant media streaming & background file transfers',
    ],
  });
});

module.exports = router;
