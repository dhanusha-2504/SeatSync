const { Prisma } = require("@prisma/client");
const env = require("../config/env");
const { getDatabaseErrorMessage } = require("../config/database");

/**
 * Global Express error-handling middleware.
 * Normalizes HTTP, JSON parsing, and Prisma errors into safe JSON responses
 * without leaking internal stack traces or database secrets in production.
 */
function errorHandler(err, req, res, next) {
  const isProduction =
    (process.env.NODE_ENV || env.nodeEnv) === "production";

  let statusCode = err.statusCode || err.status || 500;
  let message = err.message || "Internal server error";

  if (err.type === "entity.parse.failed") {
    statusCode = 400;
    message = "Invalid JSON request body.";
  } else if (err.type === "entity.too.large") {
    statusCode = 413;
    message = "Request payload is too large.";
  } else if (err instanceof Prisma.PrismaClientInitializationError) {
    statusCode = 503;
    message = getDatabaseErrorMessage(err);
  } else if (err instanceof Prisma.PrismaClientValidationError) {
    statusCode = 400;
    message = "Invalid request parameters.";
  } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (
      ["P1000", "P1001", "P1002", "P1003", "P1008", "P1012", "P1017"].includes(
        err.code
      )
    ) {
      statusCode = 503;
      message = getDatabaseErrorMessage(err);
    } else if (err.code === "P2000") {
      statusCode = 400;
      message = "One or more input values exceed the allowed length.";
    } else if (err.code === "P2002") {
      statusCode = 409;
      message = "A record with this unique value already exists.";
    } else if (err.code === "P2003") {
      statusCode = 400;
      message = "Referenced record does not exist.";
    } else if (err.code === "P2004") {
      statusCode = 400;
      message = "Database constraint violation.";
    } else if (err.code === "P2025") {
      statusCode = 404;
      message = "Requested record was not found.";
    } else if (isProduction) {
      statusCode = 500;
      message = "A database error occurred.";
    }
  } else if (statusCode >= 500 && isProduction) {
    message = "Internal server error.";
  }

  const response = {
    status: "error",
    message,
  };

  if (
    !isProduction &&
    statusCode >= 500 &&
    (process.env.NODE_ENV || env.nodeEnv) === "development" &&
    err.stack
  ) {
    response.stack = err.stack;
  }

  res.status(statusCode).json(response);
}

module.exports = errorHandler;
