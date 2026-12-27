const { verifyToken, isAuthRequired } = require('../utils/auth');
const { AppError } = require('./errorHandler');

function extractBearerToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return null;
}

/**
 * Parses JWT if present and attaches `req.user`.
 * Does not reject unauthenticated requests on its own.
 */
function attachAuth(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    req.user = null;
    return next();
  }

  try {
    const payload = verifyToken(token);
    req.user = {
      id: payload.sub || payload.id,
      username: payload.username,
      displayName: payload.displayName,
      role: payload.role === 'Patient' ? 'Patient' : 'Caregiver',
      patientId: payload.patientId || 'default',
    };
    return next();
  } catch {
    return next(new AppError('Invalid or expired authentication token', 401, 'INVALID_TOKEN'));
  }
}

/**
 * Enforces authentication when AUTH_REQUIRED is enabled (or always if `strict = true`).
 */
function requireAuth(strict = false) {
  return (req, _res, next) => {
    if ((strict || isAuthRequired()) && !req.user) {
      return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
    }
    return next();
  };
}

/**
 * Enforces role-based access control when a user is authenticated (or when AUTH_REQUIRED is active).
 * Allowed roles: e.g. 'Caregiver', 'Patient'.
 */
function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      if (isAuthRequired()) {
        return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
      }
      return next();
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(`Access denied: requires ${allowedRoles.join(' or ')} role`, 403, 'FORBIDDEN')
      );
    }

    return next();
  };
}

/**
 * Returns the patientId scope for the current request.
 */
function getScopePatientId(req) {
  return req.user?.patientId || 'default';
}

module.exports = {
  attachAuth,
  requireAuth,
  requireRole,
  getScopePatientId,
};
