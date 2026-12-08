require("dotenv").config();
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { PrismaClient } = require("@prisma/client");

const dbUrl = process.env.TEST_DATABASE_URL;

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to run integration tests in production mode.");
  process.exit(1);
}

if (!dbUrl) {
  console.error(
    "Cannot run real PostgreSQL concurrency tests: TEST_DATABASE_URL is not configured. Use a dedicated test database, never production DATABASE_URL."
  );
  process.exit(1);
}

process.env.DATABASE_URL = dbUrl;

const inventoryService = require("../../src/services/inventory.service");

describe("SeatSync Phase 6 Real PostgreSQL Concurrency Tests", () => {
  const prisma = new PrismaClient();
  let testEventId;

  before(async () => {
    await prisma.$connect();

    const created = await prisma.event.create({
      data: {
        title: "Concurrency Verification Event",
        description: "Temporary event created for PostgreSQL concurrency testing.",
        location: "Test Hall",
        eventDate: new Date("2028-01-15T10:00:00.000Z"),
        ticketPrice: "10.00",
        capacity: 10,
        remainingSeats: 10,
      },
    });
    testEventId = created.id;
  });

  after(async () => {
    if (testEventId) {
      await prisma.event.delete({ where: { id: testEventId } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  it("prevents overselling when 20 parallel database requests compete for 10 seats", async () => {
    const concurrentRequests = Array.from({ length: 20 }, () =>
      inventoryService.reserveSeats({ eventId: testEventId, quantity: 2 })
    );

    const results = await Promise.allSettled(concurrentRequests);
    const succeeded = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected");

    assert.equal(succeeded.length, 5);
    assert.equal(failed.length, 15);
    for (const rejection of failed) {
      assert.equal(rejection.reason.statusCode, 409);
      assert.equal(rejection.reason.message, "Not enough seats available.");
    }

    const finalAvailability = await inventoryService.getEventAvailability(
      testEventId
    );
    assert.equal(finalAvailability.totalCapacity, 10);
    assert.equal(finalAvailability.remainingSeats, 0);
    assert.equal(finalAvailability.availabilityStatus, "SOLD_OUT");
  });

  it("enforces PostgreSQL CHECK constraint preventing negative remainingSeats", async () => {
    await assert.rejects(
      () =>
        prisma.$executeRaw`
          UPDATE "Event" SET "remainingSeats" = -1 WHERE "id" = ${testEventId}
        `
    );
  });
});
