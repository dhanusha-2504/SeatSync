/**
 * Middleware for handling requests to undefined routes (404 Not Found).
 */
function notFound(req, res, next) {
  res.status(404).json({
    status: "error",
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

module.exports = notFound;
