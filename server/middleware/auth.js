const jwt = require('jsonwebtoken');
const User = require('../models/User');

/**
 * Direct fallback parser on raw cookie header for cg_auth_token
 */
const parseTokenFromRawCookie = (rawCookie) => {
  if (typeof rawCookie !== 'string' || !rawCookie.includes('cg_auth_token=')) {
    return null;
  }
  const match = rawCookie.match(/(?:^|;\s*)cg_auth_token=([^;]+)/);
  if (match && match[1]) {
    try {
      return decodeURIComponent(match[1].trim());
    } catch {
      return match[1].trim();
    }
  }
  return null;
};

/**
 * Extracts and validates Bearer token, ignoring invalid literal placeholders
 */
const parseTokenFromAuthHeader = (authHeader) => {
  if (typeof authHeader !== 'string') return null;
  const parts = authHeader.split(' ');
  if (parts.length >= 2 && /^bearer$/i.test(parts[0])) {
    const val = parts.slice(1).join(' ').trim();
    // Explicitly ignore invalid literal values
    if (
      val &&
      val !== 'null' &&
      val !== 'undefined' &&
      val !== 'cookie-session' &&
      val !== '[object Object]'
    ) {
      return val;
    }
  }
  return null;
};

const authMiddleware = async (req, res, next) => {
  // 1. Prioritize HttpOnly cookie (parsed by cookie middleware or raw header fallback)
  let token = req.cookies?.cg_auth_token || parseTokenFromRawCookie(req.headers?.cookie);

  // 2. Fall back to Authorization Bearer header if valid
  if (!token) {
    token = parseTokenFromAuthHeader(req.headers?.authorization || req.headers?.Authorization);
  }

  // 3. Fall back to query parameter token if valid
  if (!token && req.query?.token) {
    const qToken = String(req.query.token).trim();
    if (qToken && qToken !== 'null' && qToken !== 'undefined' && qToken !== 'cookie-session') {
      token = qToken;
    }
  }

  if (!token) {
    console.warn('[Auth 401]', { path: req.originalUrl, reason: 'no_token', hasCookieHeader: Boolean(req.headers?.cookie), ip: req.ip });
    return res.status(401).json({ error: 'Access denied. Please log in.', message: 'Access denied. Please log in.' });
  }

  const secret = process.env.JWT_SECRET || 'cloudguard_fallback_secret';

  try {
    const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
    const userId = decoded.userId || decoded.id || decoded._id;

    if (!userId) {
      console.warn('[Auth 401]', { path: req.originalUrl, reason: 'missing_userId', hasCookieHeader: Boolean(req.headers?.cookie), ip: req.ip });
      return res.status(401).json({ error: 'Invalid token payload.', message: 'Invalid token payload.' });
    }

    const dbUser = await User.findById(userId)
      .select('_id email name role isAdmin plan storageLimit storageUsed isVerified tokenVersion subscription sessions')
      .lean();

    if (!dbUser) {
      console.warn('[Auth 401]', { path: req.originalUrl, reason: 'user_not_found', userId, hasCookieHeader: Boolean(req.headers?.cookie) });
      return res.status(401).json({
        error: 'Account no longer exists. Session invalidated.',
        message: 'Account no longer exists. Session invalidated.'
      });
    }

    if (dbUser.isVerified === false) {
      console.warn('[Auth 401]', { path: req.originalUrl, reason: 'unverified_user', userId, hasCookieHeader: Boolean(req.headers?.cookie) });
      return res.status(401).json({
        error: 'Account not verified.',
        message: 'Account not verified.'
      });
    }

    const tokenVer = Number(decoded.tokenVersion ?? 0);
    const dbVer = Number(dbUser.tokenVersion ?? 0);

    if (tokenVer !== dbVer) {
      console.warn('[Auth 401]', { path: req.originalUrl, reason: 'tokenVersion_mismatch', tokenVer, dbVer, userId: dbUser._id, hasCookieHeader: Boolean(req.headers?.cookie) });
      return res.status(401).json({
        error: 'Session revoked. Please sign in again.',
        message: 'Session revoked. Please sign in again.'
      });
    }

    if (!decoded.sid) {
      console.warn('[Auth 401]', { path: req.originalUrl, reason: 'missing_sid', userId: dbUser._id, hasCookieHeader: Boolean(req.headers?.cookie) });
      return res.status(401).json({
        error: 'Session outdated. Please log in again.',
        message: 'Session outdated. Please log in again.'
      });
    }

    const activeSession = Array.isArray(dbUser.sessions)
      ? dbUser.sessions.find((s) => s.sessionId === decoded.sid)
      : null;

    if (!activeSession) {
      console.warn('[Auth 401]', { path: req.originalUrl, reason: 'session_revoked', sid: decoded.sid, userId: dbUser._id, hasCookieHeader: Boolean(req.headers?.cookie) });
      return res.status(401).json({
        error: 'Session revoked. Please log in again.',
        message: 'Session revoked. Please log in again.'
      });
    }

    req.sessionId = decoded.sid;

    const lastActiveMs = activeSession.lastActiveAt ? new Date(activeSession.lastActiveAt).getTime() : 0;
    if (!lastActiveMs || Date.now() - lastActiveMs > 5 * 60 * 1000) {
      User.updateOne(
        { _id: dbUser._id, 'sessions.sessionId': decoded.sid },
        { $set: { 'sessions.$.lastActiveAt': new Date() } }
      ).catch(() => {});
    }

    req.user = {
      ...decoded,
      _id: dbUser._id,
      id: dbUser._id.toString(),
      userId: dbUser._id.toString(),
      email: dbUser.email,
      name: dbUser.name,
      role: dbUser.role,
      isAdmin: Boolean(dbUser.isAdmin),
      plan: dbUser.plan,
      storageLimit: dbUser.storageLimit,
      storageUsed: dbUser.storageUsed,
      isVerified: dbUser.isVerified,
      tokenVersion: dbVer,
      subscription: dbUser.subscription
    };

    next();
  } catch (err) {
    console.warn('[Auth 401]', { path: req.originalUrl, reason: 'jwt_verify_error', message: err.message, hasCookieHeader: Boolean(req.headers?.cookie) });
    return res.status(401).json({ error: 'Invalid or expired token.', message: 'Invalid or expired token.' });
  }
};

authMiddleware.parseTokenFromRawCookie = parseTokenFromRawCookie;
authMiddleware.parseTokenFromAuthHeader = parseTokenFromAuthHeader;

module.exports = authMiddleware;
