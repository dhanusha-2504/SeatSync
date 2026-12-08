const { PrismaClient, Prisma } = require("@prisma/client");

// Single shared PrismaClient instance for communicating with PostgreSQL
const prisma = new PrismaClient();

/**
 * Translates Prisma and PostgreSQL connection errors into safe, readable
 * messages without exposing database passwords or connection strings.
 */
function getDatabaseErrorMessage(error) {
  if (!process.env.DATABASE_URL) {
    return "DATABASE_URL is not configured in backend/.env.";
  }

  if (error instanceof Prisma.PrismaClientInitializationError) {
    return "Could not initialize PostgreSQL connection. Check that PostgreSQL is running and DATABASE_URL is valid.";
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    switch (error.code) {
      case "P1000":
        return "PostgreSQL authentication failed. Verify the username and password in DATABASE_URL.";
      case "P1001":
        return "Cannot reach the PostgreSQL server. Make sure PostgreSQL is running.";
      case "P1002":
        return "PostgreSQL connection timed out.";
      case "P1003":
        return "Target PostgreSQL database does not exist.";
      case "P1012":
        return "Invalid or missing database configuration in backend/.env.";
      case "P1017":
        return "PostgreSQL closed the connection unexpectedly.";
      default:
        return `Database error (${error.code}).`;
    }
  }

  return "Unable to connect to PostgreSQL.";
}

/**
 * Verifies connectivity to PostgreSQL using Prisma.
 * Returns { connected: boolean, message: string }.
 */
async function verifyDatabaseConnection() {
  if (!process.env.DATABASE_URL) {
    return {
      connected: false,
      message: "DATABASE_URL is not configured in backend/.env.",
    };
  }

  try {
    await prisma.$queryRaw`SELECT 1`;
    return {
      connected: true,
      message: "PostgreSQL connection successful.",
    };
  } catch (error) {
    return {
      connected: false,
      message: getDatabaseErrorMessage(error),
    };
  }
}

module.exports = {
  prisma,
  verifyDatabaseConnection,
  getDatabaseErrorMessage,
};
