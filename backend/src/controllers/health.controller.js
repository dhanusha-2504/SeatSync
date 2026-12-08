const healthService = require("../services/health.service");

/**
 * GET /api/health
 * Returns a JSON response confirming the backend is running.
 */
async function checkHealth(req, res, next) {
  try {
    const health = await healthService.getHealthStatus();
    res.status(200).json(health);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  checkHealth,
};
