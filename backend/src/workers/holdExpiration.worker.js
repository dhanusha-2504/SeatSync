const env = require("../config/env");
const holdService = require("../services/hold.service");

let activeTimer = null;
let isCycleRunning = false;

/**
 * Executes a single expiration cleanup pass safely.
 * Database-level conditional updates ensure multiple workers or server instances
 * cannot release the same hold's seats more than once.
 */
async function runExpirationCycle() {
  if (isCycleRunning) {
    return { skipped: true, expiredCount: 0, releasedSeatsTotal: 0, expiredHolds: [] };
  }

  isCycleRunning = true;
  const timestamp = new Date().toISOString();

  try {
    const result = await holdService.expireOverdueHolds();

    if (result.expiredCount > 0) {
      for (const item of result.expiredHolds || []) {
        console.log(
          `[${timestamp}] [HoldWorker] Expired holdId=${item.holdId} eventId=${item.eventId} releasedSeats=${item.releasedSeats}`
        );
      }
    }

    return { skipped: false, ...result };
  } catch (error) {
    console.error(
      `[${timestamp}] [HoldWorker] Expiration job failed: ${error.message}`
    );
    return {
      skipped: false,
      failed: true,
      errorMessage: error.message,
      expiredCount: 0,
      releasedSeatsTotal: 0,
      expiredHolds: [],
    };
  } finally {
    isCycleRunning = false;
  }
}

/**
 * Starts the singleton hold-expiration scheduler at a configurable interval.
 * Runs an immediate catch-up pass on startup so holds that expired while the
 * server was offline are reclaimed right away.
 */
function startHoldExpirationWorker(
  intervalMs = env.holdCleanupIntervalMs,
  { runImmediately = true } = {}
) {
  if (activeTimer) {
    return stopHoldExpirationWorker;
  }

  const safeInterval =
    Number.isFinite(Number(intervalMs)) && Number(intervalMs) >= 1000
      ? Number(intervalMs)
      : env.holdCleanupIntervalMs;

  if (runImmediately) {
    runExpirationCycle();
  }

  activeTimer = setInterval(() => {
    runExpirationCycle();
  }, safeInterval);

  if (typeof activeTimer.unref === "function") {
    activeTimer.unref();
  }

  return stopHoldExpirationWorker;
}

/**
 * Stops the active scheduler instance cleanly.
 */
function stopHoldExpirationWorker() {
  if (activeTimer) {
    clearInterval(activeTimer);
    activeTimer = null;
  }
}

function isWorkerRunning() {
  return activeTimer !== null;
}

module.exports = {
  runExpirationCycle,
  startHoldExpirationWorker,
  stopHoldExpirationWorker,
  isWorkerRunning,
};
