const { prisma } = require("../config/database");
const { createHttpError } = require("./auth.service");
const holdService = require("./hold.service");
const inventoryService = require("./inventory.service");
const { parsePositiveIntId } = require("../utils/validators");

function parseHoldId(rawId) {
  return parsePositiveIntId(rawId, "hold ID");
}

function parseBookingId(rawId) {
  return parsePositiveIntId(rawId, "booking ID");
}

function validateIdempotencyKey(rawKey) {
  if (typeof rawKey !== "string") {
    throw createHttpError(400, "Idempotency-Key header is required.");
  }
  const key = rawKey.trim();
  if (key.length === 0 || key.length > 128) {
    throw createHttpError(
      400,
      "Idempotency-Key must be between 1 and 128 characters."
    );
  }
  return key;
}

function serializeBooking(booking) {
  const serialized = {
    id: booking.id,
    eventId: booking.eventId,
    eventName: booking.event?.title || "",
    quantity: booking.quantity,
    status: booking.status,
    createdAt: booking.createdAt,
  };

  if (booking.event?.location !== undefined) {
    serialized.eventLocation = booking.event.location;
  }
  if (booking.event?.eventDate !== undefined) {
    serialized.eventDate = booking.event.eventDate;
  }
  if (booking.event?.ticketPrice !== undefined) {
    serialized.ticketPrice = Number(booking.event.ticketPrice);
  }
  if (booking.event?.remainingSeats !== undefined) {
    serialized.eventRemainingSeats = booking.event.remainingSeats;
  }
  if (booking.event?.capacity !== undefined) {
    serialized.eventCapacity = booking.event.capacity;
  }

  return serialized;
}

/**
 * Resolves an idempotent retry by looking up the saved booking for (userId, idempotencyKey).
 */
async function resolveExistingIdempotentBooking({
  userId,
  holdId,
  idempotencyKey,
}) {
  const existingByKey = await prisma.booking.findUnique({
    where: {
      userId_idempotencyKey: {
        userId,
        idempotencyKey,
      },
    },
    include: {
      event: { select: { id: true, title: true } },
    },
  });

  if (!existingByKey) {
    return null;
  }

  if (existingByKey.seatHoldId !== holdId) {
    throw createHttpError(
      409,
      "Idempotency-Key was already used for a different seat hold."
    );
  }

  return {
    booking: serializeBooking(existingByKey),
    alreadyConfirmed: true,
  };
}

/**
 * Confirms an ACTIVE, unexpired SeatHold owned by the authenticated user
 * and creates a Booking inside one PostgreSQL transaction with idempotency protection.
 *
 * Does NOT deduct or release Event.remainingSeats (seats were already held in Phase 7).
 */
async function confirmSeatHold({ userId, holdId, idempotencyKey }) {
  const parsedHoldId = parseHoldId(holdId);
  const validKey = validateIdempotencyKey(idempotencyKey);

  // Check if this exact user + idempotencyKey already produced a booking
  const preExisting = await resolveExistingIdempotentBooking({
    userId,
    holdId: parsedHoldId,
    idempotencyKey: validKey,
  });
  if (preExisting) {
    return preExisting;
  }

  // Ensure any overdue ACTIVE hold transitions cleanly to EXPIRED and releases seats
  await holdService.expireSingleHold(parsedHoldId);

  try {
    return await prisma.$transaction(async (tx) => {
      // Re-check idempotency inside transaction before attempting confirmation
      const existingInTx = await tx.booking.findUnique({
        where: {
          userId_idempotencyKey: {
            userId,
            idempotencyKey: validKey,
          },
        },
        include: {
          event: { select: { id: true, title: true } },
        },
      });

      if (existingInTx) {
        if (existingInTx.seatHoldId !== parsedHoldId) {
          throw createHttpError(
            409,
            "Idempotency-Key was already used for a different seat hold."
          );
        }
        return {
          booking: serializeBooking(existingInTx),
          alreadyConfirmed: true,
        };
      }

      const hold = await tx.seatHold.findUnique({
        where: { id: parsedHoldId },
        include: {
          event: { select: { id: true, title: true } },
        },
      });

      if (!hold) {
        throw createHttpError(404, "Seat hold not found.");
      }

      if (hold.userId !== userId) {
        throw createHttpError(
          403,
          "You do not have permission to confirm this seat hold."
        );
      }

      // Atomically transition ACTIVE -> CONFIRMED only while hold is still unexpired
      const transitionedRows = await tx.$executeRaw`
        UPDATE "SeatHold"
        SET "status" = 'CONFIRMED'::"SeatHoldStatus"
        WHERE "id" = ${parsedHoldId}
          AND "userId" = ${userId}
          AND "status" = 'ACTIVE'::"SeatHoldStatus"
          AND "expiresAt" > NOW()
      `;

      if (Number(transitionedRows) === 0) {
        // Check whether a concurrent request with the same key just finished confirming
        const concurrentByKey = await tx.booking.findUnique({
          where: {
            userId_idempotencyKey: {
              userId,
              idempotencyKey: validKey,
            },
          },
          include: {
            event: { select: { id: true, title: true } },
          },
        });

        if (concurrentByKey) {
          if (concurrentByKey.seatHoldId !== parsedHoldId) {
            throw createHttpError(
              409,
              "Idempotency-Key was already used for a different seat hold."
            );
          }
          return {
            booking: serializeBooking(concurrentByKey),
            alreadyConfirmed: true,
          };
        }

        const latestHold = await tx.seatHold.findUnique({
          where: { id: parsedHoldId },
        });

        if (latestHold?.status === "CONFIRMED") {
          throw createHttpError(
            409,
            "This seat hold has already been confirmed."
          );
        }
        if (latestHold?.status === "CANCELLED") {
          throw createHttpError(
            409,
            "This seat hold was cancelled and cannot be confirmed."
          );
        }
        throw createHttpError(
          409,
          "This seat hold has expired and cannot be confirmed."
        );
      }

      const createdBooking = await tx.booking.create({
        data: {
          userId,
          eventId: hold.eventId,
          seatHoldId: hold.id,
          quantity: hold.quantity,
          status: "CONFIRMED",
          idempotencyKey: validKey,
        },
        include: {
          event: { select: { id: true, title: true } },
        },
      });

      return {
        booking: serializeBooking(createdBooking),
        alreadyConfirmed: false,
      };
    });
  } catch (error) {
    // Handle concurrent unique constraint race on (userId, idempotencyKey) or seatHoldId
    if (error.code === "P2002") {
      const recovered = await resolveExistingIdempotentBooking({
        userId,
        holdId: parsedHoldId,
        idempotencyKey: validKey,
      });
      if (recovered) {
        return recovered;
      }
      throw createHttpError(
        409,
        "A booking has already been created for this seat hold."
      );
    }
    throw error;
  }
}

/**
 * Fetches paginated bookings owned strictly by the authenticated user
 * with optional status (ALL|CONFIRMED|CANCELLED) and timeframe (ALL|UPCOMING|PAST) filters,
 * sorted by creation date newest first.
 */
async function getUserBookings(
  userId,
  { status = "ALL", timeframe = "ALL", page = 1, limit = 10 } = {}
) {
  const normalizedStatus =
    typeof status === "string" ? status.trim().toUpperCase() : "ALL";
  const normalizedTimeframe =
    typeof timeframe === "string" ? timeframe.trim().toUpperCase() : "ALL";

  if (!["ALL", "CONFIRMED", "CANCELLED"].includes(normalizedStatus)) {
    throw createHttpError(
      400,
      "Invalid booking status filter. Allowed values: ALL, CONFIRMED, CANCELLED."
    );
  }

  if (!["ALL", "UPCOMING", "PAST"].includes(normalizedTimeframe)) {
    throw createHttpError(
      400,
      "Invalid timeframe filter. Allowed values: ALL, UPCOMING, PAST."
    );
  }

  const parsedPage = Number(page);
  const parsedLimit = Number(limit);
  const safePage =
    Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const safeLimit =
    Number.isInteger(parsedLimit) && parsedLimit > 0
      ? Math.min(parsedLimit, 50)
      : 10;
  const skip = (safePage - 1) * safeLimit;

  const where = { userId };

  if (normalizedStatus !== "ALL") {
    where.status = normalizedStatus;
  }

  if (normalizedTimeframe === "UPCOMING") {
    where.event = { eventDate: { gte: new Date() } };
  } else if (normalizedTimeframe === "PAST") {
    where.event = { eventDate: { lt: new Date() } };
  }

  const [bookings, total] = await Promise.all([
    prisma.booking.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: safeLimit,
      include: {
        event: {
          select: {
            id: true,
            title: true,
            location: true,
            eventDate: true,
            ticketPrice: true,
            capacity: true,
            remainingSeats: true,
          },
        },
      },
    }),
    prisma.booking.count({ where }),
  ]);

  return {
    bookings: bookings.map(serializeBooking),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

/**
 * Cancels a CONFIRMED booking owned by the authenticated user and atomically
 * releases its seats back to Event.remainingSeats inside one transaction.
 *
 * Keeps the Booking record (status = CANCELLED) for history and never reverts
 * the associated SeatHold back to ACTIVE.
 */
async function cancelBooking({ userId, bookingId }) {
  const parsedBookingId = parseBookingId(bookingId);

  return prisma.$transaction(async (tx) => {
    const existing = await tx.booking.findUnique({
      where: { id: parsedBookingId },
      include: {
        event: {
          select: { id: true, title: true, location: true, eventDate: true },
        },
      },
    });

    if (!existing) {
      throw createHttpError(404, "Booking not found.");
    }

    if (existing.userId !== userId) {
      throw createHttpError(
        403,
        "You do not have permission to cancel this booking."
      );
    }

    // Atomically transition CONFIRMED -> CANCELLED; only the winning transaction releases seats
    const transitionedRows = await tx.$executeRaw`
      UPDATE "Booking"
      SET "status" = 'CANCELLED'::"BookingStatus"
      WHERE "id" = ${parsedBookingId}
        AND "userId" = ${userId}
        AND "status" = 'CONFIRMED'::"BookingStatus"
    `;

    if (Number(transitionedRows) === 0) {
      const latest = await tx.booking.findUnique({
        where: { id: parsedBookingId },
      });

      if (latest?.status === "CANCELLED") {
        throw createHttpError(409, "Booking is already cancelled.");
      }

      throw createHttpError(409, "Booking cannot be cancelled.");
    }

    const updatedEvent = await inventoryService.releaseSeatsInTransaction(tx, {
      eventId: existing.eventId,
      quantity: existing.quantity,
    });

    const cancelledBooking = await tx.booking.findUnique({
      where: { id: parsedBookingId },
      include: {
        event: {
          select: {
            id: true,
            title: true,
            location: true,
            eventDate: true,
            ticketPrice: true,
            capacity: true,
            remainingSeats: true,
          },
        },
      },
    });

    return {
      booking: serializeBooking(cancelledBooking),
      remainingSeats: updatedEvent.remainingSeats,
    };
  });
}

module.exports = {
  confirmSeatHold,
  getUserBookings,
  cancelBooking,
};
