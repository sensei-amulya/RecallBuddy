const crypto = require('crypto');
const logger = require('../utils/logger');
const metricsService = require('../services/metricsService');

/**
 * Attach a correlation ID (`X-Request-Id`) and log completed requests.
 */
function requestContext(req, res, next) {
  const incomingId = req.headers['x-request-id'];
  const requestId =
    typeof incomingId === 'string' && incomingId.trim()
      ? incomingId.trim().slice(0, 64)
      : crypto.randomUUID();

  req.id = requestId;
  res.setHeader('X-Request-Id', requestId);

  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    metricsService.recordHttpRequest(res.statusCode, durationMs);
    if (req.path === '/health' && res.statusCode < 400) return;
    logger.info('http_request', {
      requestId,
      method: req.method,
      path: req.originalUrl || req.url,
      status: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
    });
  });

  next();
}

module.exports = requestContext;
