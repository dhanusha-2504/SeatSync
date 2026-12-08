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
    "Cannot run real PostgreSQL reconciliation tests: TEST_DATABASE_URL is not configured. Use a dedicated test database, never production DATABASE_URL."
  );
  process.exit(1);
}

process.env.DATABASE_URL = dbUrl;

const holdService = require("../../src/services/hold.service");
const bookingService = require("../../src/services/booking.service");
const reconciliationService = require("../../src/services/reconciliation.service");
const holdWorker = require("../../src/workers/holdExpiration.worker");

describe("SeatSync Phase 11 Real PostgreSQL Worker & Reconciliation Tests", () => {
  const prisma = new PrismaClient();
  let adminId;
  let studentId;
  let eventId;

  before(async () => {
    await prisma.$connect();

    const hash = await bcrypt.hash("TestPass123", 4);
    const admin = await prisma.user.create({
      data: {
        name: "Reconcile Admin",
        email: `reconcile-admin-${Date.now()}@university.edu`,
        passwordHash: hash,
        role: "ADMIN",
      },
    });
    const student = await prisma.user.create({
      data: {
        name: "Reconcile Student",
        email: `reconcile-student-${Date.now()}@university.edu`,
        passwordHash: hash,
        role: "STUDENT",
      },
    });
    adminId = admin.id;
    studentId = student.id;

    const ev = await prisma.event.create({
      data: {
        title: "Reconciliation PG Event",
        description: "Temporary event for PostgreSQL worker and reconciliation tests.",
        location: "Main Hall",
        eventDate: new Date("2028-04-01T10:00:00.000Z"),
        ticketPrice: "15.00",
        capacity: 20,
        remainingSeats: 20,
      },
    });
    eventId = ev.id;
  });

  after(async () => {
    if (eventId) {
      await prisma.inventoryAuditLog.deleteMany({ where: { eventId } }).catch(() => {});
      await prisma.booking.deleteMany({ where: { eventId } }).catch(() => {});
      await prisma.seatHold.deleteMany({ where: { eventId } }).catch(() => {});
      await prisma.event.delete({ where: { id: eventId } }).catch(() => {});
    }
    if (adminId) await prisma.user.delete({ where: { id: adminId } }).catch(() => {});
    if (studentId) await prisma.user.delete({ where: { id: studentId } }).catch(() => {});
    await prisma.$disconnect();
  });

  it("expires holds once under simultaneous worker runs, reconciles, and audits manual drift repair", async () => {
    // 1. Active hold (2 seats)
    await holdService.createSeatHold({
      userId: studentId,
      eventId,
      quantity: 2,
    });

    // 2. Confirmed booking (4 seats)
    const holdForBooking = await holdService.createSeatHold({
      userId: studentId,
      eventId,
      quantity: 4,
    });
    await bookingService.confirmSeatHold({
      userId: studentId,
      holdId: holdForBooking.hold.id,
      idempotencyKey: `pg-reconcile-confirm-${Date.now()}`,
    });

    // 3. Cancelled booking (3 seats -> should NOT occupy inventory)
    const holdForCancelled = await holdService.createSeatHold({
      userId: studentId,
      eventId,
      quantity: 3,
    });
    const cancelledRes = await bookingService.confirmSeatHold({
      userId: studentId,
      holdId: holdForCancelled.hold.id,
      idempotencyKey: `pg-reconcile-cancel-${Date.now()}`,
    });
    await bookingService.cancelBooking({
      userId: studentId,
      bookingId: cancelledRes.booking.id,
    });

    // 4. Overdue hold (5 seats)
    const overdueHold = await holdService.createSeatHold({
      userId: studentId,
      eventId,
      quantity: 5,
    });
    await prisma.$executeRaw`
      UPDATE "SeatHold"
      SET "expiresAt" = NOW() - INTERVAL '1 minute'
      WHERE "id" = ${overdueHold.hold.id}
    `;

    // Two workers simultaneously expire overdue hold
    await Promise.all([
      holdWorker.runExpirationCycle(),
      holdService.expireOverdueHolds({ eventId }),
    ]);

    // Expected remainingSeats = 20 - 2 (active) - 4 (confirmed booking) = 14
    const report1 = await reconciliationService.getReconciliationReport();
    const row1 = report1.report.find((r) => r.eventId === eventId);
    assert.equal(row1.calculatedRemainingSeats, 14);
    assert.equal(row1.storedRemainingSeats, 14);
    assert.equal(row1.consistencyStatus, "CONSISTENT");

    // Intentionally drift stored remainingSeats to 10 in PostgreSQL
    await prisma.event.update({
      where: { id: eventId },
      data: { remainingSeats: 10 },
    });

    const report2 = await reconciliationService.getReconciliationReport();
    const row2 = report2.report.find((r) => r.eventId === eventId);
    assert.equal(row2.consistencyStatus, "MISMATCH");
    assert.equal(row2.difference, -4);

    // Safe admin correction repairs to 14 and records InventoryAuditLog
    const correction = await reconciliationService.correctEventInventory({
      eventId,
      adminUserId: adminId,
      reason: "PostgreSQL test drift correction",
    });
    assert.equal(correction.corrected, true);
    assert.equal(correction.auditLog.correctedRemaining, 14);
  });
});
