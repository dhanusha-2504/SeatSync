const app = require("./app");
const env = require("./config/env");
const { prisma, verifyDatabaseConnection } = require("./config/database");
const {
  startHoldExpirationWorker,
  stopHoldExpirationWorker,
} = require("./workers/holdExpiration.worker");

const server = app.listen(env.port, async () => {
  console.log(`SeatSync backend running on http://localhost:${env.port}`);

  const dbStatus = await verifyDatabaseConnection();
  if (dbStatus.connected) {
    console.log(dbStatus.message);
  } else {
    console.warn(`Database check: ${dbStatus.message}`);
  }

  if (env.nodeEnv !== "test") {
    startHoldExpirationWorker(env.holdCleanupIntervalMs);
  }
});

// Gracefully stop background workers and close database connections on shutdown
async function shutdown() {
  stopHoldExpirationWorker();
  await prisma.$disconnect();
  server.close(() => {
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
