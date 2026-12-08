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

// Security HTTP headers & hide framework signature
app.disable("x-powered-by");
app.use(helmet());

// Strict CORS configuration for the expected frontend origin
app.use(
  cors({
    origin: env.clientUrl,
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
