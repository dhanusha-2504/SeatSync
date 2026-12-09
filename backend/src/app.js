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

function resolveAllowedOrigins() {
  const raw = process.env.CLIENT_URL || env.clientUrl;
  return String(raw || "")
    .split(",")
    .map((item) => env.normalizeOriginUrl(item))
    .filter(Boolean);
}

// Strict CORS configuration for the expected frontend origin(s)
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) {
        return callback(null, true);
      }
      const allowedOrigins = resolveAllowedOrigins();
      const normalizedRequestOrigin = env.normalizeOriginUrl(origin);
      if (allowedOrigins.includes(normalizedRequestOrigin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    methods: ["GET", "POST", "PUT", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key"],
  })
);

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
