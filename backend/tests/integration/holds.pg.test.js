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
    "Cannot run real PostgreSQL seat-hold concurrency tests: TEST_DATABASE_URL is not configured. Use a dedicated test database, never production DATABASE_URL."
  );
  process.exit(1);
}

process.env.DATABASE_URL = dbUrl;

const holdService = require("../../src/services/hold.service");

describe("SeatSync Phase 7 Real PostgreSQL Hold Concurrency Tests", () => {
  const prisma = new PrismaClient();
  let user1Id;
  let user2Id;
  let testEventId;

  before(async () => {
    await prisma.$connect();

    const hash = await bcrypt.hash("TestPass123", 4);
    const u1 = await prisma.user.create({
      data: {
        name: "Hold Test User 1",
        email: `hold-test-1-${Date.now()}@university.edu`,
        passwordHash: hash,
      },
    });
    const u2 = await prisma.user.create({
      data: {
        name: "Hold Test User 2",
        email: `hold-test-2-${Date.now()}@university.edu`,
        passwordHash: hash,
      },
    });
    user1Id = u1.id;
    user2Id = u2.id;

    const ev = await prisma.event.create({
      data: {
        title: "Hold Concurrency Event",
        description: "Temporary event for PostgreSQL hold concurrency testing.",
        location: "Test Hall",
        eventDate: new Date("2028-02-01T10:00:00.000Z"),
        ticketPrice: "5.00",
        capacity: 2,
        remainingSeats: 2,
      },
    });
    testEventId = ev.id;
  });

  after(async () => {
    if (testEventId) {
      await prisma.seatHold.deleteMany({ where: { eventId: testEventId } }).catch(() => {});
      await prisma.event.delete({ where: { id: testEventId } }).catch(() => {});
    }
    if (user1Id) await prisma.user.delete({ where: { id: user1Id } }).catch(() => {});
    if (user2Id) await prisma.user.delete({ where: { id: user2Id } }).catch(() => {});
    await prisma.$disconnect();
  });

  it("allows only one user when two users race to hold the last 2 seats", async () => {
    const results = await Promise.allSettled([
      holdService.createSeatHold({ userId: user1Id, eventId: testEventId, quantity: 2 }),
      holdService.createSeatHold({ userId: user2Id, eventId: testEventId, quantity: 2 }),
    ]);

    const wins = results.filter((r) => r.status === "fulfilled");
    const losses = results.filter((r) => r.status === "rejected");

    assert.equal(wins.length, 1);
    assert.equal(losses.length, 1);
    assert.equal(losses[0].reason.statusCode, 409);

    const updatedEvent = await prisma.event.findUnique({ where: { id: testEventId } });
    assert.equal(updatedEvent.remainingSeats, 0);
  });

  it("prevents double seat release under simultaneous expiration workers and cancellation", async () => {
    const activeHold = await prisma.seatHold.findFirst({
      where: { eventId: testEventId, status: "ACTIVE" },
    });

    // Force hold past expiresAt in PostgreSQL
    await prisma.$executeRaw`
      UPDATE "SeatHold"
      SET "expiresAt" = NOW() - INTERVAL '1 minute'
      WHERE "id" = ${activeHold.id}
    `;

    const outcomes = await Promise.allSettled([
      holdService.expireSingleHold(activeHold.id),
      holdService.expireSingleHold(activeHold.id),
      holdService.cancelSeatHold({ holdId: activeHold.id, userId: activeHold.userId }),
    ]);

    const expiredWins = outcomes.filter(
      (r) => r.status === "fulfilled" && r.value.expired === true
    );
    assert.equal(expiredWins.length, 1);

    const updatedEvent = await prisma.event.findUnique({ where: { id: testEventId } });
    assert.equal(updatedEvent.remainingSeats, 2);
  });
});
