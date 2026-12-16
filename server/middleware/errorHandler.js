const logger = require('../utils/logger');

class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Catch-all 404 handler for unknown API routes.
 */
function apiNotFoundHandler(req, res) {
  res.status(404).json({
    error: `Endpoint not found: ${req.method} ${req.originalUrl}`,
    code: 'NOT_FOUND',
    requestId: req.id,
  });
}

/**
 * Centralized Express error handler.
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const statusCode = err.statusCode || (err.type === 'entity.parse.failed' ? 400 : 500);
  const code = err.code || (statusCode === 400 ? 'BAD_REQUEST' : 'INTERNAL_ERROR');
  const message =
    statusCode >= 500 && process.env.NODE_ENV === 'production'
      ? 'Internal server error'
      : err.message || 'Internal server error';

  if (statusCode >= 500) {
    logger.error('unhandled_error', {
      requestId: req.id,
      method: req.method,
      path: req.originalUrl,
      error: err.message,
      stack: process.env.NODE_ENV === 'production' ? undefined : err.stack,
    });
  }

  res.status(statusCode).json({
    error: message,
    code,
    requestId: req.id,
  });
}

module.exports = { AppError, apiNotFoundHandler, errorHandler };
