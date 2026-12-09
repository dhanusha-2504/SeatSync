const dotenv = require("dotenv");

// Load environment variables from backend/.env into process.env
dotenv.config();

const parsedCleanupInterval = Number(process.env.HOLD_CLEANUP_INTERVAL_MS);

function normalizeOriginUrl(rawUrl) {
  return String(rawUrl || "").trim().replace(/\/+$/, "");
}

function parseTrustProxy(rawValue) {
  if (rawValue === undefined || rawValue === "") {
    return 1;
  }
  if (rawValue === "false") return false;
  if (rawValue === "true") return true;
  const numeric = Number(rawValue);
  return Number.isInteger(numeric) && numeric >= 0 ? numeric : rawValue;
}

const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || "development",
  clientUrl: normalizeOriginUrl(
    process.env.CLIENT_URL || "http://localhost:5173"
  ),
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  databaseUrl: process.env.DATABASE_URL || "",
  jwtSecret: process.env.JWT_SECRET || "",
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d",
  holdCleanupIntervalMs:
    Number.isFinite(parsedCleanupInterval) && parsedCleanupInterval >= 1000
      ? parsedCleanupInterval
      : 30000,
};

module.exports = env;
module.exports.normalizeOriginUrl = normalizeOriginUrl;
module.exports.parseTrustProxy = parseTrustProxy;
