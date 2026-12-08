const { verifyDatabaseConnection } = require("../config/database");

/**
 * Checks whether the backend server is running and tests PostgreSQL connectivity.
 */
async function getHealthStatus() {
  const dbCheck = await verifyDatabaseConnection();

  return {
    status: "ok",
    app: "SeatSync Backend",
    database: dbCheck.connected ? "connected" : "disconnected",
    databaseMessage: dbCheck.message,
    timestamp: new Date().toISOString(),
  };
}

module.exports = {
  getHealthStatus,
};
