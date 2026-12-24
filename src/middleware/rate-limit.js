import rateLimit from 'express-rate-limit';
import config from '../config/index.js';
import { HttpError } from '../utils/http-error.js';

const passthrough = (_req, _res, next) => next();

function createLimiter({ windowMs, limit }, message, keyGenerator) {
  if (!config.rateLimit.enabled) return passthrough;
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7', // RateLimit / RateLimit-Policy headers
    legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
    // Route through the central error handler so 429s use the same JSON envelope.
    handler: (_req, _res, next) => next(new HttpError(429, 'RATE_LIMITED', message)),
  });
}

/** Broad safety net for the whole API (per client IP). */
export const generalLimiter = createLimiter(
  config.rateLimit.general,
  'Too many requests, please slow down and try again later'
);

/** Strict limit on register/login to slow down password guessing and account spam. */
export const authLimiter = createLimiter(
  config.rateLimit.auth,
  'Too many authentication attempts, please try again later'
);
