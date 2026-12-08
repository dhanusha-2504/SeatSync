const { createHttpError } = require("../services/auth.service");

/**
 * Strictly parses a positive whole-number ID (rejects booleans, floats, and "1abc").
 */
function parsePositiveIntId(rawId, label = "ID") {
  if (typeof rawId === "number") {
    if (!Number.isInteger(rawId) || rawId <= 0) {
      throw createHttpError(400, `Invalid ${label}.`);
    }
    return rawId;
  }

  if (typeof rawId === "string") {
    const trimmed = rawId.trim();
    if (!/^\d+$/.test(trimmed)) {
      throw createHttpError(400, `Invalid ${label}.`);
    }
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
      throw createHttpError(400, `Invalid ${label}.`);
    }
    return parsed;
  }

  throw createHttpError(400, `Invalid ${label}.`);
}

/**
 * Validates that a numeric value is not a boolean/object/empty string.
 */
function parseStrictNumber(rawValue) {
  if (
    rawValue === undefined ||
    rawValue === null ||
    typeof rawValue === "boolean" ||
    typeof rawValue === "object"
  ) {
    return NaN;
  }
  if (typeof rawValue === "string" && rawValue.trim() === "") {
    return NaN;
  }
  return Number(rawValue);
}

module.exports = {
  parsePositiveIntId,
  parseStrictNumber,
};
