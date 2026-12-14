const crypto = require('crypto');
const User = require('../models/User');

/**
 * Extracts a sanitized client IP address and allow-listed browser/OS metadata
 * from the incoming HTTP request. Raw User-Agent strings are never stored.
 */
function parseClientDevice(req) {
  const xff = req?.headers?.['x-forwarded-for'];
  const firstForwardedIp = typeof xff === 'string' ? xff.split(',')[0].trim() : '';
  const rawIp =
    req?.headers?.['cf-connecting-ip'] ||
    firstForwardedIp ||
    req?.socket?.remoteAddress ||
    '';

  const ipAddress = String(rawIp)
    .replace(/^::ffff:/i, '')
    .replace(/[^0-9a-fA-F:.]/g, '')
    .slice(0, 45);

  const ua = typeof req?.headers?.['user-agent'] === 'string' ? req.headers['user-agent'] : '';

  if (/CloudGuardApp/i.test(ua)) {
    const isIos = /iPhone|iPad|iOS/i.test(ua);
    return {
      deviceLabel: isIos ? 'CloudGuard App on iOS' : 'CloudGuard App on Android',
      deviceType: 'mobile',
      browser: 'CloudGuard App',
      os: isIos ? (/iPad/i.test(ua) ? 'iPadOS' : 'iOS') : 'Android',
      ipAddress,
    };
  }

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Brave/i.test(ua)) browser = 'Brave';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/Chrome\/|CriOS/i.test(ua)) browser = 'Chrome';
  else if (/Firefox\/|FxiOS/i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  let os = 'Unknown OS';
  let deviceType = 'unknown';

  if (/Web0S|webOS|SmartTV|Tizen|BRAVIA|Android TV/i.test(ua)) {
    os = 'Smart TV';
    deviceType = 'tv';
  } else if (/iPad/i.test(ua)) {
    os = 'iPadOS';
    deviceType = 'tablet';
  } else if (/iPhone|iPod/i.test(ua)) {
    os = 'iOS';
    deviceType = 'mobile';
  } else if (/Android/i.test(ua)) {
    os = 'Android';
    deviceType = !/Mobile/i.test(ua) && /Tablet/i.test(ua) ? 'tablet' : 'mobile';
  } else if (/Windows/i.test(ua)) {
    os = 'Windows';
    deviceType = 'desktop';
  } else if (/Mac OS X|Macintosh/i.test(ua)) {
    os = 'macOS';
    deviceType = 'desktop';
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
    deviceType = 'desktop';
  }

  const deviceLabel = os === 'Unknown OS' ? browser : `${browser} on ${os}`;

  return {
    deviceLabel,
    deviceType,
    browser,
    os,
    ipAddress,
  };
}

/**
 * Builds a fresh session subdocument for the current request without persisting it.
 */
function buildSessionEntry(req) {
  const sessionId = crypto.randomUUID();
  const now = new Date();
  return {
    sessionId,
    ...parseClientDevice(req),
    createdAt: now,
    lastActiveAt: now,
  };
}

/**
 * Atomically records a new device session and caps stored sessions to the
 * 15 most recently active entries to avoid Mongoose VersionError races.
 */
async function createAndPruneSession(userId, req) {
  const sessionEntry = buildSessionEntry(req);

  await User.updateOne(
    { _id: userId },
    {
      $push: {
        sessions: {
          $each: [sessionEntry],
          $sort: { lastActiveAt: -1 },
          $slice: 15,
        },
      },
    }
  );

  return sessionEntry.sessionId;
}

module.exports = {
  parseClientDevice,
  buildSessionEntry,
  createAndPruneSession,
};
