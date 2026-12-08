const jwt = require("jsonwebtoken");
const { prisma } = require("../config/database");
const { getJwtSecret } = require("../services/auth.service");

/**
 * Verifies the Bearer JWT in the Authorization header, loads the user's
 * current role from PostgreSQL, and attaches req.user.
 */
async function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      status: "error",
      message: "Authentication required. Missing Bearer token.",
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      status: "error",
      message: "Authentication required. Empty token.",
    });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, getJwtSecret(), { algorithms: ["HS256"] });
  } catch (error) {
    if (error.statusCode === 500) {
      return next(error);
    }

    const message =
      error.name === "TokenExpiredError"
        ? "Session expired. Please log in again."
        : "Invalid or expired authentication token.";

    return res.status(401).json({
      status: "error",
      message,
    });
  }

  if (!decoded || typeof decoded.userId !== "number") {
    return res.status(401).json({
      status: "error",
      message: "Invalid authentication token payload.",
    });
  }

  try {
    // Load the user's authoritative role from PostgreSQL
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: { id: true, email: true, role: true },
    });

    if (!user) {
      return res.status(401).json({
        status: "error",
        message: "Authenticated user no longer exists.",
      });
    }

    req.user = {
      id: user.id,
      email: user.email,
      role: user.role || "STUDENT",
    };

    return next();
  } catch (error) {
    return next(error);
  }
}

/**
 * Restricts route access to users with one of the specified roles.
 */
function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        status: "error",
        message: "Forbidden. Administrator access is required for this action.",
      });
    }

    return next();
  };
}

module.exports = {
  authenticateToken,
  authorizeRoles,
};
