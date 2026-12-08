const { prisma } = require("../config/database");
const { createHttpError } = require("./auth.service");
const { parsePositiveIntId, parseStrictNumber } = require("../utils/validators");

/**
 * Formats a Prisma Event record cleanly for JSON API responses.
 */
function serializeEvent(event) {
  return {
    id: event.id,
    title: event.title,
    description: event.description,
    location: event.location,
    eventDate: event.eventDate,
    ticketPrice: Number(event.ticketPrice),
    capacity: event.capacity,
    remainingSeats: event.remainingSeats,
    createdAt: event.createdAt,
  };
}

/**
 * Parses and validates an integer route ID parameter.
 */
function parseEventId(rawId) {
  return parsePositiveIntId(rawId, "event ID");
}

function validateTitle(title) {
  if (typeof title !== "string") {
    throw createHttpError(400, "Event title is required.");
  }
  const trimmed = title.trim();
  if (trimmed.length < 2 || trimmed.length > 150) {
    throw createHttpError(
      400,
      "Event title must be between 2 and 150 characters."
    );
  }
  return trimmed;
}

function validateDescription(description) {
  if (typeof description !== "string") {
    throw createHttpError(400, "Event description is required.");
  }
  const trimmed = description.trim();
  if (trimmed.length < 5 || trimmed.length > 2000) {
    throw createHttpError(
      400,
      "Event description must be between 5 and 2000 characters."
    );
  }
  return trimmed;
}

function validateLocation(location) {
  if (typeof location !== "string") {
    throw createHttpError(400, "Event location is required.");
  }
  const trimmed = location.trim();
  if (trimmed.length < 2 || trimmed.length > 200) {
    throw createHttpError(
      400,
      "Event location must be between 2 and 200 characters."
    );
  }
  return trimmed;
}

function validateEventDate(rawDate) {
  if (!rawDate || (typeof rawDate !== "string" && !(rawDate instanceof Date))) {
    throw createHttpError(400, "A valid future event date is required.");
  }
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) {
    throw createHttpError(400, "Invalid event date format.");
  }
  if (parsed.getTime() <= Date.now()) {
    throw createHttpError(400, "Event date must be in the future.");
  }
  return parsed;
}

function validateTicketPrice(rawPrice) {
  const price = parseStrictNumber(rawPrice);
  if (!Number.isFinite(price) || price < 0) {
    throw createHttpError(400, "Ticket price cannot be negative.");
  }
  return price.toFixed(2);
}

function validateCapacity(rawCapacity) {
  const capacity = parseStrictNumber(rawCapacity);
  if (!Number.isInteger(capacity) || capacity <= 0) {
    throw createHttpError(
      400,
      "Seat capacity must be a positive whole number."
    );
  }
  return capacity;
}

/**
 * Creates a new event in PostgreSQL with remainingSeats set equal to capacity.
 */
async function createEvent(rawInput) {
  const title = validateTitle(rawInput.title);
  const description = validateDescription(rawInput.description);
  const location = validateLocation(rawInput.location);
  const eventDate = validateEventDate(rawInput.eventDate);
  const ticketPrice = validateTicketPrice(rawInput.ticketPrice);
  const capacity = validateCapacity(rawInput.capacity);

  const created = await prisma.event.create({
    data: {
      title,
      description,
      location,
      eventDate,
      ticketPrice,
      capacity,
      // Never trust client input for remainingSeats
      remainingSeats: capacity,
    },
  });

  return serializeEvent(created);
}

/**
 * Fetches paginated events ordered by upcoming eventDate.
 */
async function getAllEvents({ page = 1, limit = 9 } = {}) {
  const parsedPage = Number(page);
  const parsedLimit = Number(limit);

  const safePage =
    Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const safeLimit =
    Number.isInteger(parsedLimit) && parsedLimit > 0
      ? Math.min(parsedLimit, 50)
      : 9;

  const skip = (safePage - 1) * safeLimit;

  const [events, total] = await Promise.all([
    prisma.event.findMany({
      orderBy: { eventDate: "asc" },
      skip,
      take: safeLimit,
    }),
    prisma.event.count(),
  ]);

  return {
    events: events.map(serializeEvent),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

/**
 * Fetches a single event by ID from PostgreSQL.
 */
async function getEventById(rawId) {
  const id = parseEventId(rawId);

  const event = await prisma.event.findUnique({
    where: { id },
  });

  if (!event) {
    throw createHttpError(404, "Event not found.");
  }

  return serializeEvent(event);
}

/**
 * Updates event fields and preserves capacity/remainingSeats consistency
 * against active seat holds and confirmed bookings inside a transaction.
 */
async function updateEvent(rawId, rawInput) {
  const id = parseEventId(rawId);
  const updates = {};

  if (rawInput.title !== undefined) {
    updates.title = validateTitle(rawInput.title);
  }
  if (rawInput.description !== undefined) {
    updates.description = validateDescription(rawInput.description);
  }
  if (rawInput.location !== undefined) {
    updates.location = validateLocation(rawInput.location);
  }
  if (rawInput.eventDate !== undefined) {
    updates.eventDate = validateEventDate(rawInput.eventDate);
  }
  if (rawInput.ticketPrice !== undefined) {
    updates.ticketPrice = validateTicketPrice(rawInput.ticketPrice);
  }

  const hasCapacityChange = rawInput.capacity !== undefined;
  const newCapacity = hasCapacityChange
    ? validateCapacity(rawInput.capacity)
    : undefined;

  if (Object.keys(updates).length === 0 && !hasCapacityChange) {
    throw createHttpError(400, "No valid fields provided to update.");
  }

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.event.findUnique({ where: { id } });
    if (!existing) {
      throw createHttpError(404, "Event not found.");
    }

    if (hasCapacityChange) {
      const [activeHolds, confirmedBookings] = await Promise.all([
        tx.seatHold.aggregate({
          where: {
            eventId: id,
            status: "ACTIVE",
            expiresAt: { gt: new Date() },
          },
          _sum: { quantity: true },
        }),
        tx.booking.aggregate({
          where: {
            eventId: id,
            status: "CONFIRMED",
          },
          _sum: { quantity: true },
        }),
      ]);

      const heldSeats = activeHolds._sum.quantity || 0;
      const bookedSeats = confirmedBookings._sum.quantity || 0;
      const allocatedSeats = Math.max(
        heldSeats + bookedSeats,
        existing.capacity - existing.remainingSeats
      );

      if (newCapacity < allocatedSeats) {
        throw createHttpError(
          409,
          `Cannot reduce capacity to ${newCapacity}; ${allocatedSeats} seat(s) are already held or booked.`
        );
      }

      updates.capacity = newCapacity;
      updates.remainingSeats = newCapacity - allocatedSeats;
    }

    return tx.event.update({
      where: { id },
      data: updates,
    });
  });

  return serializeEvent(updated);
}

/**
 * Deletes an event only when no active holds or confirmed bookings exist.
 */
async function deleteEvent(rawId) {
  const id = parseEventId(rawId);

  const existing = await prisma.event.findUnique({ where: { id } });
  if (!existing) {
    throw createHttpError(404, "Event not found.");
  }

  const [activeHoldsCount, confirmedBookingsCount] = await Promise.all([
    prisma.seatHold.count({
      where: {
        eventId: id,
        status: "ACTIVE",
        expiresAt: { gt: new Date() },
      },
    }),
    prisma.booking.count({
      where: {
        eventId: id,
        status: "CONFIRMED",
      },
    }),
  ]);

  if (activeHoldsCount > 0 || confirmedBookingsCount > 0) {
    throw createHttpError(
      409,
      "Cannot delete event because it has active seat holds or confirmed bookings."
    );
  }

  await prisma.event.delete({ where: { id } });
}

module.exports = {
  createEvent,
  getAllEvents,
  getEventById,
  updateEvent,
  deleteEvent,
};
