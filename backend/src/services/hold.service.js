const { prisma } = require("../config/database");
const { createHttpError } = require("./auth.service");
const inventoryService = require("./inventory.service");
const { parsePositiveIntId } = require("../utils/validators");

const HOLD_TTL_MINUTES = 10;

function parseHoldId(rawId) {
  return parsePositiveIntId(rawId, "hold ID");
}

function serializeHold(hold) {
  return {
    id: hold.id,
    eventId: hold.eventId,
    quantity: hold.quantity,
    status: hold.status,
    expiresAt: hold.expiresAt,
    createdAt: hold.createdAt,
  };
}

/**
 * Fetches current database timestamp from PostgreSQL (SELECT NOW())
 * so hold creation and expiration share the exact same clock.
 */
async function getDatabaseNow(tx) {
  if (typeof tx.$queryRaw === "function") {
    const rows = await tx.$queryRaw`SELECT NOW() AS now`;
    if (Array.isArray(rows) && rows[0] && rows[0].now) {
      return new Date(rows[0].now);
    }
  }
  return new Date();
}

/**
 * Atomically transitions a single ACTIVE overdue hold to EXPIRED and releases
 * its seats back to Event.remainingSeats inside one PostgreSQL transaction.
 *
 * Only releases seats when the conditional UPDATE modifies 1 row, ensuring
 * simultaneous expiration workers or cancellation cannot double-release seats.
 */
async function expireSingleHold(rawHoldId) {
  const holdId = parseHoldId(rawHoldId);

  return prisma.$transaction(async (tx) => {
    const transitionedRows = await tx.$executeRaw`
      UPDATE "SeatHold"
      SET "status" = 'EXPIRED'::"SeatHoldStatus"
      WHERE "id" = ${holdId}
        AND "status" = 'ACTIVE'::"SeatHoldStatus"
        AND "expiresAt" <= NOW()
    `;

    if (Number(transitionedRows) === 0) {
      return { expired: false, releasedSeats: 0 };
    }

    const hold = await tx.seatHold.findUnique({
      where: { id: holdId },
      select: { id: true, eventId: true, quantity: true },
    });

    if (!hold) {
      return { expired: false, releasedSeats: 0 };
    }

    await inventoryService.releaseSeatsInTransaction(tx, {
      eventId: hold.eventId,
      quantity: hold.quantity,
    });

    return {
      expired: true,
      holdId: hold.id,
      eventId: hold.eventId,
      releasedSeats: hold.quantity,
    };
  });
}

/**
 * Finds all ACTIVE holds whose expiresAt <= database NOW() (optionally filtered
 * by eventId or userId) and safely expires each one atomically.
 */
async function expireOverdueHolds({ eventId, userId } = {}) {
  const where = {
    status: "ACTIVE",
    expiresAt: { lte: new Date() },
  };

  if (eventId !== undefined) {
    where.eventId = inventoryService.parseEventId(eventId);
  }
  if (userId !== undefined) {
    where.userId = userId;
  }

  // Use PostgreSQL NOW() when querying overdue holds if $queryRaw is available
  let overdueHolds;
  if (typeof prisma.$queryRaw === "function") {
    if (where.eventId !== undefined) {
      overdueHolds = await prisma.$queryRaw`
        SELECT "id"
        FROM "SeatHold"
        WHERE "status" = 'ACTIVE'::"SeatHoldStatus"
          AND "expiresAt" <= NOW()
          AND "eventId" = ${where.eventId}
      `;
    } else if (where.userId !== undefined) {
      overdueHolds = await prisma.$queryRaw`
        SELECT "id"
        FROM "SeatHold"
        WHERE "status" = 'ACTIVE'::"SeatHoldStatus"
          AND "expiresAt" <= NOW()
          AND "userId" = ${where.userId}
      `;
    } else {
      overdueHolds = await prisma.$queryRaw`
        SELECT "id"
        FROM "SeatHold"
        WHERE "status" = 'ACTIVE'::"SeatHoldStatus"
          AND "expiresAt" <= NOW()
      `;
    }
  } else {
    overdueHolds = await prisma.seatHold.findMany({
      where,
      select: { id: true },
    });
  }

  if (!Array.isArray(overdueHolds) || overdueHolds.length === 0) {
    return { expiredCount: 0, releasedSeatsTotal: 0, expiredHolds: [] };
  }

  let expiredCount = 0;
  let releasedSeatsTotal = 0;
  const expiredHolds = [];

  for (const row of overdueHolds) {
    const result = await expireSingleHold(row.id);
    if (result.expired) {
      expiredCount += 1;
      releasedSeatsTotal += result.releasedSeats;
      expiredHolds.push({
        holdId: result.holdId,
        eventId: result.eventId,
        releasedSeats: result.releasedSeats,
      });
    }
  }

  return { expiredCount, releasedSeatsTotal, expiredHolds };
}

/**
 * Creates a temporary 10-minute ACTIVE seat hold inside a transaction
 * after atomically reserving seats from Event.remainingSeats.
 */
async function createSeatHold({ userId, eventId, quantity }) {
  const parsedEventId = inventoryService.parseEventId(eventId);
  const validQuantity = inventoryService.validateSeatQuantity(quantity);

  // Lazily reclaim any already-expired holds on this event before reserving
  await expireOverdueHolds({ eventId: parsedEventId });

  return prisma.$transaction(async (tx) => {
    const updatedEvent = await inventoryService.reserveSeatsInTransaction(tx, {
      eventId: parsedEventId,
      quantity: validQuantity,
    });

    const dbNow = await getDatabaseNow(tx);
    const expiresAt = new Date(
      dbNow.getTime() + HOLD_TTL_MINUTES * 60 * 1000
    );

    const hold = await tx.seatHold.create({
      data: {
        userId,
        eventId: parsedEventId,
        quantity: validQuantity,
        status: "ACTIVE",
        expiresAt,
      },
    });

    return {
      hold: serializeHold(hold),
      remainingSeats: updatedEvent.remainingSeats,
    };
  });
}

/**
 * Fetches one hold owned by the authenticated user (expiring it if overdue).
 */
async function getHoldById({ holdId, userId }) {
  const parsedHoldId = parseHoldId(holdId);

  const initialHold = await prisma.seatHold.findUnique({
    where: { id: parsedHoldId },
    include: {
      event: {
        select: { id: true, title: true, location: true, eventDate: true },
      },
    },
  });

  if (!initialHold) {
    throw createHttpError(404, "Seat hold not found.");
  }

  if (initialHold.userId !== userId) {
    throw createHttpError(
      403,
      "You do not have permission to access this seat hold."
    );
  }

  // Ensure an overdue ACTIVE hold transitions cleanly before returning its status
  await expireSingleHold(parsedHoldId);

  const freshHold = await prisma.seatHold.findUnique({
    where: { id: parsedHoldId },
    include: {
      event: {
        select: { id: true, title: true, location: true, eventDate: true },
      },
    },
  });

  return {
    ...serializeHold(freshHold),
    event: freshHold.event,
  };
}

/**
 * Lists all seat holds owned by the authenticated user.
 */
async function getUserHolds(userId) {
  await expireOverdueHolds({ userId });

  const holds = await prisma.seatHold.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    include: {
      event: {
        select: { id: true, title: true, location: true, eventDate: true },
      },
    },
  });

  return holds.map((hold) => ({
    ...serializeHold(hold),
    event: hold.event,
  }));
}

/**
 * Cancels an ACTIVE hold owned by the authenticated user and atomically
 * releases its seats back to Event.remainingSeats inside one transaction.
 */
async function cancelSeatHold({ holdId, userId }) {
  const parsedHoldId = parseHoldId(holdId);

  return prisma.$transaction(async (tx) => {
    const existing = await tx.seatHold.findUnique({
      where: { id: parsedHoldId },
    });

    if (!existing) {
      throw createHttpError(404, "Seat hold not found.");
    }

    if (existing.userId !== userId) {
      throw createHttpError(
        403,
        "You do not have permission to cancel this seat hold."
      );
    }

    const transitionedRows = await tx.$executeRaw`
      UPDATE "SeatHold"
      SET "status" = 'CANCELLED'::"SeatHoldStatus"
      WHERE "id" = ${parsedHoldId}
        AND "userId" = ${userId}
        AND "status" = 'ACTIVE'::"SeatHoldStatus"
        AND "expiresAt" > NOW()
    `;

    if (Number(transitionedRows) === 0) {
      const latest = await tx.seatHold.findUnique({
        where: { id: parsedHoldId },
      });

      if (latest?.status === "CONFIRMED") {
        throw createHttpError(
          409,
          "Confirmed seat holds cannot be cancelled."
        );
      }
      if (latest?.status === "CANCELLED") {
        throw createHttpError(
          409,
          "Seat hold has already been cancelled."
        );
      }
      throw createHttpError(409, "Seat hold has already expired.");
    }

    const updatedEvent = await inventoryService.releaseSeatsInTransaction(tx, {
      eventId: existing.eventId,
      quantity: existing.quantity,
    });

    const cancelledHold = await tx.seatHold.findUnique({
      where: { id: parsedHoldId },
    });

    return {
      hold: serializeHold(cancelledHold),
      remainingSeats: updatedEvent.remainingSeats,
    };
  });
}

module.exports = {
  HOLD_TTL_MINUTES,
  createSeatHold,
  getHoldById,
  getUserHolds,
  cancelSeatHold,
  expireSingleHold,
  expireOverdueHolds,
};
