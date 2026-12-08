const rateLimit = require("express-rate-limit");

/**
 * Creates a rate-limiting middleware for authentication endpoints
 * to defend against brute-force login and registration abuse.
 */
function createAuthRateLimiter({
  windowMs = 15 * 60 * 1000,
  limit = Number(process.env.AUTH_RATE_LIMIT_MAX) || 20,
} = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        status: "error",
        message: "Too many authentication attempts. Please try again later.",
      });
    },
  });
}

const authRateLimiter = createAuthRateLimiter();

module.exports = {
  createAuthRateLimiter,
  authRateLimiter,
};
