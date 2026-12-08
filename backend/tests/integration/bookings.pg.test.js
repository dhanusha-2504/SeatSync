require("dotenv").config();
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const { PrismaClient } = require("@prisma/client");

const dbUrl = process.env.TEST_DATABASE_URL;

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to run integration tests in production mode.");
  process.exit(1);
}

if (!dbUrl) {
  console.error(
    "Cannot run real PostgreSQL booking confirmation tests: TEST_DATABASE_URL is not configured. Use a dedicated test database, never production DATABASE_URL."
  );
  process.exit(1);
}

process.env.DATABASE_URL = dbUrl;

const holdService = require("../../src/services/hold.service");
const bookingService = require("../../src/services/booking.service");

describe("SeatSync Phase 8 Real PostgreSQL Booking & Idempotency Tests", () => {
  const prisma = new PrismaClient();
  let user1Id;
  let user2Id;
  let testEventId;

  before(async () => {
    await prisma.$connect();

    const hash = await bcrypt.hash("TestPass123", 4);
    const u1 = await prisma.user.create({
      data: {
        name: "Booking User 1",
        email: `booking-test-1-${Date.now()}@university.edu`,
        passwordHash: hash,
      },
    });
    const u2 = await prisma.user.create({
      data: {
        name: "Booking User 2",
        email: `booking-test-2-${Date.now()}@university.edu`,
        passwordHash: hash,
      },
    });
    user1Id = u1.id;
    user2Id = u2.id;

    const ev = await prisma.event.create({
      data: {
        title: "Booking Concurrency Event",
        description: "Temporary event for PostgreSQL booking idempotency tests.",
        location: "Test Auditorium",
        eventDate: new Date("2028-03-01T10:00:00.000Z"),
        ticketPrice: "10.00",
        capacity: 10,
        remainingSeats: 10,
      },
    });
    testEventId = ev.id;
  });

  after(async () => {
    if (testEventId) {
      await prisma.booking.deleteMany({ where: { eventId: testEventId } }).catch(() => {});
      await prisma.seatHold.deleteMany({ where: { eventId: testEventId } }).catch(() => {});
      await prisma.event.delete({ where: { id: testEventId } }).catch(() => {});
    }
    if (user1Id) await prisma.user.delete({ where: { id: user1Id } }).catch(() => {});
    if (user2Id) await prisma.user.delete({ where: { id: user2Id } }).catch(() => {});
    await prisma.$disconnect();
  });

  it("handles simultaneous confirmation requests with the same Idempotency-Key and keeps remainingSeats unchanged", async () => {
    const holdRes = await holdService.createSeatHold({
      userId: user1Id,
      eventId: testEventId,
      quantity: 3,
    });
    const holdId = holdRes.hold.id;
    assert.equal(holdRes.remainingSeats, 7);

    // Reject another user trying to confirm
    await assert.rejects(
      () =>
        bookingService.confirmSeatHold({
          userId: user2Id,
          holdId,
          idempotencyKey: "other-user-attempt",
        }),
      (err) => err.statusCode === 403
    );

    const results = await Promise.all([
      bookingService.confirmSeatHold({
        userId: user1Id,
        holdId,
        idempotencyKey: "pg-idem-key-1",
      }),
      bookingService.confirmSeatHold({
        userId: user1Id,
        holdId,
        idempotencyKey: "pg-idem-key-1",
      }),
      bookingService.confirmSeatHold({
        userId: user1Id,
        holdId,
        idempotencyKey: "pg-idem-key-1",
      }),
    ]);

    const bookingIds = new Set(results.map((r) => r.booking.id));
    assert.equal(bookingIds.size, 1);

    const countInDb = await prisma.booking.count({
      where: { seatHoldId: holdId },
    });
    assert.equal(countInDb, 1);

    const eventAfter = await prisma.event.findUnique({
      where: { id: testEventId },
    });
    assert.equal(eventAfter.remainingSeats, 7);
  });

  it("handles simultaneous booking cancellations in PostgreSQL and releases seats exactly once", async () => {
    const booking = await prisma.booking.findFirst({
      where: { eventId: testEventId, userId: user1Id, status: "CONFIRMED" },
    });

    // Reject another user trying to cancel
    await assert.rejects(
      () =>
        bookingService.cancelBooking({
          userId: user2Id,
          bookingId: booking.id,
        }),
      (err) => err.statusCode === 403
    );

    const outcomes = await Promise.allSettled([
      bookingService.cancelBooking({ userId: user1Id, bookingId: booking.id }),
      bookingService.cancelBooking({ userId: user1Id, bookingId: booking.id }),
    ]);

    const wins = outcomes.filter((r) => r.status === "fulfilled");
    const losses = outcomes.filter((r) => r.status === "rejected");

    assert.equal(wins.length, 1);
    assert.equal(losses.length, 1);
    assert.equal(losses[0].reason.statusCode, 409);

    const eventAfterCancel = await prisma.event.findUnique({
      where: { id: testEventId },
    });
    assert.equal(eventAfterCancel.remainingSeats, 10);

    const bookingInDb = await prisma.booking.findUnique({
      where: { id: booking.id },
    });
    assert.equal(bookingInDb.status, "CANCELLED");

    const holdInDb = await prisma.seatHold.findUnique({
      where: { id: booking.seatHoldId },
    });
    assert.equal(holdInDb.status, "CONFIRMED");

    // Verify My Bookings history isolates per user and preserves cancelled record
    const user1History = await bookingService.getUserBookings(user1Id, {
      status: "CANCELLED",
    });
    const user2History = await bookingService.getUserBookings(user2Id);
    assert.equal(user1History.bookings.length, 1);
    assert.equal(user1History.bookings[0].status, "CANCELLED");
    assert.equal(user2History.bookings.length, 0);
  });
});
