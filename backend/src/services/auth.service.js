const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const env = require("../config/env");
const { prisma } = require("../config/database");

const SALT_ROUNDS = 12;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Creates a standardized HTTP error object for controllers and middleware.
 */
function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

/**
 * Ensures JWT_SECRET is configured before signing or verifying tokens.
 */
function getJwtSecret() {
  const secret = String(process.env.JWT_SECRET || env.jwtSecret || "").trim();
  if (!secret) {
    throw createHttpError(
      500,
      "JWT_SECRET is not configured in backend/.env."
    );
  }
  return secret;
}

function normalizeRegistrationRole(rawRole) {
  if (rawRole === undefined || rawRole === null || rawRole === "") {
    return "STUDENT";
  }
  if (typeof rawRole !== "string") {
    throw createHttpError(
      400,
      "Invalid account role. Allowed values: STUDENT, ORGANISER."
    );
  }
  const normalized = rawRole.trim().toUpperCase();
  if (normalized === "STUDENT" || normalized === "ATTENDEE") {
    return "STUDENT";
  }
  if (
    normalized === "ADMIN" ||
    normalized === "ORGANISER" ||
    normalized === "ORGANIZER"
  ) {
    return "ADMIN";
  }
  throw createHttpError(
    400,
    "Invalid account role. Allowed values: STUDENT, ORGANISER."
  );
}

/**
 * Sanitizes and validates registration inputs.
 */
function validateRegistrationInput({ name, email, password, role }) {
  if (
    typeof name !== "string" ||
    typeof email !== "string" ||
    typeof password !== "string"
  ) {
    throw createHttpError(400, "Name, email, and password are required.");
  }

  const sanitizedName = name.trim();
  const sanitizedEmail = email.trim().toLowerCase();
  const resolvedRole = normalizeRegistrationRole(role);

  if (sanitizedName.length < 2 || sanitizedName.length > 100) {
    throw createHttpError(
      400,
      "Name must be between 2 and 100 characters."
    );
  }

  if (sanitizedEmail.length > 254 || !EMAIL_REGEX.test(sanitizedEmail)) {
    throw createHttpError(400, "Please provide a valid email address.");
  }

  if (password.length < 8 || password.length > 128) {
    throw createHttpError(
      400,
      "Password must be between 8 and 128 characters long."
    );
  }

  return {
    name: sanitizedName,
    email: sanitizedEmail,
    password,
    role: resolvedRole,
  };
}

/**
 * Sanitizes and validates login inputs.
 */
function validateLoginInput({ email, password }) {
  if (typeof email !== "string" || typeof password !== "string") {
    throw createHttpError(400, "Email and password are required.");
  }

  const sanitizedEmail = email.trim().toLowerCase();

  if (
    sanitizedEmail.length > 254 ||
    !EMAIL_REGEX.test(sanitizedEmail) ||
    password.length === 0 ||
    password.length > 128
  ) {
    throw createHttpError(400, "Please enter a valid email and password.");
  }

  return {
    email: sanitizedEmail,
    password,
  };
}

/**
 * Registers a new user (defaults to STUDENT; accepts ORGANISER/ADMIN when selected).
 */
async function registerUser(rawInput) {
  const { name, email, password, role } = validateRegistrationInput(rawInput);

  const existingUser = await prisma.user.findUnique({
    where: { email },
  });

  if (existingUser) {
    throw createHttpError(409, "An account with this email already exists.");
  }

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

  const user = await prisma.user.create({
    data: {
      name,
      email,
      passwordHash,
      role,
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
    },
  });

  return user;
}

/**
 * Verifies user credentials and returns a signed JWT plus safe user profile.
 */
async function loginUser(rawInput) {
  const { email, password } = validateLoginInput(rawInput);

  const user = await prisma.user.findUnique({
    where: { email },
  });

  if (!user) {
    throw createHttpError(401, "Invalid email or password.");
  }

  const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
  if (!isPasswordValid) {
    throw createHttpError(401, "Invalid email or password.");
  }

  const token = jwt.sign(
    { userId: user.id, email: user.email, role: user.role },
    getJwtSecret(),
    {
      algorithm: "HS256",
      expiresIn: process.env.JWT_EXPIRES_IN || env.jwtExpiresIn,
    }
  );

  return {
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
    },
  };
}

/**
 * Fetches basic profile info for the authenticated user ID (never returns passwordHash).
 */
async function getCurrentUser(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
    },
  });

  if (!user) {
    throw createHttpError(404, "Authenticated user no longer exists.");
  }

  return user;
}

module.exports = {
  registerUser,
  loginUser,
  getCurrentUser,
  getJwtSecret,
  createHttpError,
};
