const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const env = require("./config/env");
const healthRoutes = require("./routes/health.routes");
const authRoutes = require("./routes/auth.routes");
const eventRoutes = require("./routes/event.routes");
const holdRoutes = require("./routes/hold.routes");
const bookingRoutes = require("./routes/booking.routes");
const adminRoutes = require("./routes/admin.routes");
const notFound = require("./middleware/notFound");
const errorHandler = require("./middleware/errorHandler");

const app = express();

// Trust the first reverse-proxy hop (Render, Railway, Nginx, Cloudflare)
// so express-rate-limit identifies client IPs without ValidationError.
app.set("trust proxy", env.trustProxy);

// Security HTTP headers & hide framework signature
app.disable("x-powered-by");
app.use(helmet());

const DEPLOYED_FRONTEND_ORIGIN_REGEX =
  /^https:\/\/seat-sync-3y53(?:-[a-z0-9-]+)?\.vercel\.app$/i;
const LOCALHOST_ORIGIN_REGEX =
  /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

function resolveAllowedOrigins() {
  const raw = process.env.CLIENT_URL || env.clientUrl;
  return String(raw || "")
    .split(",")
    .map((item) => env.normalizeOriginUrl(item))
    .filter(Boolean);
}

function isOriginAllowed(origin) {
  const normalized = env.normalizeOriginUrl(origin);
  if (!normalized) return false;

  if (resolveAllowedOrigins().includes(normalized)) {
    return true;
  }

  if (DEPLOYED_FRONTEND_ORIGIN_REGEX.test(normalized)) {
    return true;
  }

  if (
    process.env.ALLOW_LOCALHOST_CORS !== "false" &&
    LOCALHOST_ORIGIN_REGEX.test(normalized)
  ) {
    return true;
  }

  return false;
}

const corsOptions = {
  origin(origin, callback) {
    if (!origin) {
      return callback(null, true);
    }
    if (isOriginAllowed(origin)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key"],
  credentials: true,
  optionsSuccessStatus: 204,
};

// Strict CORS configuration for deployed, preview, and localhost origins
app.use(cors(corsOptions));
app.options("*", cors(corsOptions));

// Limit JSON request body size to mitigate large-payload abuse
app.use(express.json({ limit: "16kb" }));

// API routes
app.use("/api/health", healthRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/holds", holdRoutes);
app.use("/api/bookings", bookingRoutes);
app.use("/api/admin", adminRoutes);

// Fallback & centralized error middleware
app.use(notFound);
app.use(errorHandler);

module.exports = app;
