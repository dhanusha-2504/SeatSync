const dotenv = require("dotenv");

// Load environment variables from backend/.env into process.env
dotenv.config();

const parsedCleanupInterval = Number(process.env.HOLD_CLEANUP_INTERVAL_MS);

const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || "development",
  clientUrl: process.env.CLIENT_URL || "http://localhost:5173",
  databaseUrl: process.env.DATABASE_URL || "",
  jwtSecret: process.env.JWT_SECRET || "",
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d",
  holdCleanupIntervalMs:
    Number.isFinite(parsedCleanupInterval) && parsedCleanupInterval >= 1000
      ? parsedCleanupInterval
      : 30000,
};

module.exports = env;
