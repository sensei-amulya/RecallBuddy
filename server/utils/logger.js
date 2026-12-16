const LEVELS = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

function getThreshold() {
  const envLevel = (process.env.LOG_LEVEL || (process.env.NODE_ENV === 'test' ? 'warn' : 'info')).toLowerCase();
  return LEVELS[envLevel] ?? LEVELS.info;
}

function formatEntry(level, message, meta) {
  const timestamp = new Date().toISOString();
  if (process.env.LOG_FORMAT === 'json') {
    return JSON.stringify({ timestamp, level, message, ...(meta || {}) });
  }
  const metaStr = meta && Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
  return `[${timestamp}] ${level.toUpperCase()} ${message}${metaStr}`;
}

const logger = {
  debug(message, meta) {
    if (getThreshold() <= LEVELS.debug) {
      console.debug(formatEntry('debug', message, meta));
    }
  },
  info(message, meta) {
    if (getThreshold() <= LEVELS.info) {
      console.log(formatEntry('info', message, meta));
    }
  },
  warn(message, meta) {
    if (getThreshold() <= LEVELS.warn) {
      console.warn(formatEntry('warn', message, meta));
    }
  },
  error(message, meta) {
    if (getThreshold() <= LEVELS.error) {
      console.error(formatEntry('error', message, meta));
    }
  },
};

module.exports = logger;
