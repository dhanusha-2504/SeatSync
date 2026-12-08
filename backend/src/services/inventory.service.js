const { prisma } = require("../config/database");
const { createHttpError } = require("./auth.service");
const { parsePositiveIntId, parseStrictNumber } = require("../utils/validators");

/**
 * Parses and validates an event ID route parameter.
 */
function parseEventId(rawId) {
  return parsePositiveIntId(rawId, "event ID");
}

/**
 * Validates that seat quantity is a positive whole number.
 * Rejects 0, negatives, floats, booleans, and non-numeric strings.
 */
function validateSeatQuantity(rawQuantity) {
  const quantity = parseStrictNumber(rawQuantity);
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw createHttpError(400, "Seat quantity must be a positive integer.");
  }

  return quantity;
}

/**
 * Computes a clear availability status from authoritative database seat counts.
 */
function getAvailabilityStatus(remainingSeats) {
  if (remainingSeats <= 0) {
    return "SOLD_OUT";
  }
  if (remainingSeats <= 5) {
    return "LIMITED";
  }
  return "AVAILABLE";
}

/**
 * Fetches authoritative capacity and remainingSeats from PostgreSQL.
 */
async function getEventAvailability(rawEventId) {
  const eventId = parseEventId(rawEventId);

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: {
      id: true,
      title: true,
      capacity: true,
      remainingSeats: true,
    },
  });

  if (!event) {
    throw createHttpError(404, "Event not found.");
  }

  const availabilityStatus = getAvailabilityStatus(event.remainingSeats);

  return {
    eventId: event.id,
    title: event.title,
    totalCapacity: event.capacity,
    remainingSeats: event.remainingSeats,
    availabilityStatus,
    isAvailable: event.remainingSeats > 0,
  };
}

/**
 * Atomically decrements Event.remainingSeats inside an existing Prisma
 * transaction only when remainingSeats >= quantity.
 *
 * Uses a single conditional UPDATE so PostgreSQL row-level locking prevents
 * concurrent requests from overselling capacity.
 */
async function reserveSeatsInTransaction(tx, { eventId, quantity }) {
  const parsedEventId = parseEventId(eventId);
  const validQuantity = validateSeatQuantity(quantity);

  const affectedRows = await tx.$executeRaw`
    UPDATE "Event"
    SET "remainingSeats" = "remainingSeats" - ${validQuantity}
    WHERE "id" = ${parsedEventId}
      AND "remainingSeats" >= ${validQuantity}
  `;

  if (Number(affectedRows) === 0) {
    const existing = await tx.event.findUnique({
      where: { id: parsedEventId },
      select: { id: true, remainingSeats: true },
    });

    if (!existing) {
      throw createHttpError(404, "Event not found.");
    }

    throw createHttpError(409, "Not enough seats available.");
  }

  return tx.event.findUnique({
    where: { id: parsedEventId },
    select: {
      id: true,
      capacity: true,
      remainingSeats: true,
    },
  });
}

/**
 * Atomically increments Event.remainingSeats inside an existing Prisma
 * transaction while ensuring remainingSeats never exceeds capacity.
 */
async function releaseSeatsInTransaction(tx, { eventId, quantity }) {
  const parsedEventId = parseEventId(eventId);
  const validQuantity = validateSeatQuantity(quantity);

  const affectedRows = await tx.$executeRaw`
    UPDATE "Event"
    SET "remainingSeats" = "remainingSeats" + ${validQuantity}
    WHERE "id" = ${parsedEventId}
      AND "remainingSeats" + ${validQuantity} <= "capacity"
  `;

  if (Number(affectedRows) === 0) {
    const existing = await tx.event.findUnique({
      where: { id: parsedEventId },
      select: { id: true, capacity: true, remainingSeats: true },
    });

    if (!existing) {
      throw createHttpError(404, "Event not found.");
    }

    throw createHttpError(
      409,
      "Cannot release seats because remaining seats would exceed event capacity."
    );
  }

  return tx.event.findUnique({
    where: { id: parsedEventId },
    select: {
      id: true,
      capacity: true,
      remainingSeats: true,
    },
  });
}

/**
 * Executes an atomic seat reservation inside a PostgreSQL transaction.
 * Reusable by upcoming SeatHold and Booking phases, and testable directly
 * against PostgreSQL for concurrency verification.
 */
async function reserveSeats({ eventId, quantity }) {
  return prisma.$transaction((tx) =>
    reserveSeatsInTransaction(tx, { eventId, quantity })
  );
}

/**
 * Executes an atomic seat release inside a PostgreSQL transaction.
 */
async function releaseSeats({ eventId, quantity }) {
  return prisma.$transaction((tx) =>
    releaseSeatsInTransaction(tx, { eventId, quantity })
  );
}

module.exports = {
  parseEventId,
  validateSeatQuantity,
  getAvailabilityStatus,
  getEventAvailability,
  reserveSeatsInTransaction,
  releaseSeatsInTransaction,
  reserveSeats,
  releaseSeats,
};
