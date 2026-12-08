const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET =
  process.env.JWT_SECRET || "test-only-jwt-secret-key-for-seatsync";
process.env.JWT_EXPIRES_IN = "1h";

const { prisma } = require("../../src/config/database");
const holdWorker = require("../../src/workers/holdExpiration.worker");
const holdService = require("../../src/services/hold.service");
const app = require("../../src/app");

describe("SeatSync Phase 11 Hold Cleanup Worker & Inventory Reconciliation Tests", () => {
  let server;
  let baseUrl;
  let adminToken;
  let studentToken;

  const users = [
    { id: 1, email: "admin@university.edu", role: "ADMIN" },
    { id: 2, email: "student@university.edu", role: "STUDENT" },
  ];

  // Event 1: Capacity 20
  // - Hold #1: ACTIVE unexpired (3 seats)
  // - Hold #2: ACTIVE overdue (4 seats) -> will expire via worker
  // - Hold #3: CONFIRMED (5 seats) -> paired with Booking #1 CONFIRMED (5 seats) -> must NOT double count!
  // - Hold #4: CONFIRMED (2 seats) -> paired with Booking #2 CANCELLED (2 seats) -> must NOT occupy inventory!
  // - Hold #5: CANCELLED (3 seats) -> must NOT occupy inventory!
  // After Hold #2 expires: expected remaining = 20 - 3 (active) - 5 (confirmed booking) = 12.
  // Event 1 stored remainingSeats starts at 8 (4 from Hold #2 still deducted -> becomes 12 after Hold #2 expires).
  //
  // Event 2: Intentionally inconsistent! Capacity 30, 1 confirmed booking of 4 seats -> expected remaining = 26,
  // but stored remainingSeats = 20 (mismatch of -6).
  const events = [
    {
      id: 1,
      title: "Consistent Campus Summit",
      capacity: 20,
      remainingSeats: 8,
    },
    {
      id: 2,
      title: "Drifted Workshop",
      capacity: 30,
      remainingSeats: 20,
    },
  ];

  const seatHolds = [
    {
      id: 1,
      userId: 2,
      eventId: 1,
      quantity: 3,
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    },
    {
      id: 2,
      userId: 2,
      eventId: 1,
      quantity: 4,
      status: "ACTIVE",
      expiresAt: new Date(Date.now() - 2 * 60 * 1000), // Expired
    },
    {
      id: 3,
      userId: 2,
      eventId: 1,
      quantity: 5,
      status: "CONFIRMED",
      expiresAt: new Date(Date.now() - 10 * 60 * 1000),
    },
    {
      id: 4,
      userId: 2,
      eventId: 1,
      quantity: 2,
      status: "CONFIRMED",
      expiresAt: new Date(Date.now() - 10 * 60 * 1000),
    },
    {
      id: 5,
      userId: 2,
      eventId: 1,
      quantity: 3,
      status: "CANCELLED",
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    },
  ];

  const bookings = [
    { id: 1, userId: 2, eventId: 1, seatHoldId: 3, quantity: 5, status: "CONFIRMED" },
    { id: 2, userId: 2, eventId: 1, seatHoldId: 4, quantity: 2, status: "CANCELLED" },
    { id: 3, userId: 2, eventId: 2, seatHoldId: 99, quantity: 4, status: "CONFIRMED" },
  ];

  const auditLogs = [];
  let nextAuditId = 1;

  const originals = {
    userFindUnique: prisma.user.findUnique,
    eventFindMany: prisma.event.findMany,
    eventFindUnique: prisma.event.findUnique,
    eventUpdate: prisma.event.update,
    seatHoldFindUnique: prisma.seatHold.findUnique,
    seatHoldAggregate: prisma.seatHold.aggregate,
    bookingAggregate: prisma.booking.aggregate,
    auditCreate: prisma.inventoryAuditLog.create,
    auditFindMany: prisma.inventoryAuditLog.findMany,
    auditCount: prisma.inventoryAuditLog.count,
    queryRaw: prisma.$queryRaw,
    executeRaw: prisma.$executeRaw,
    transaction: prisma.$transaction,
  };

  function runRawQuery(strings, ...values) {
    const sql = strings.join(" ");
    if (sql.includes("SELECT NOW()")) {
      return [{ now: new Date() }];
    }
    if (sql.includes('FROM "SeatHold"')) {
      const now = new Date();
      return seatHolds
        .filter((h) => {
          if (h.status !== "ACTIVE" || h.expiresAt > now) return false;
          if (sql.includes('"eventId" =') && h.eventId !== values[0]) return false;
          return true;
        })
        .map((h) => ({ id: h.id }));
    }
    return [];
  }

  function runRawExecute(strings, ...values) {
    const sql = strings.join(" ");
    if (
      sql.includes('UPDATE "SeatHold"') &&
      sql.includes("SET \"status\" = 'EXPIRED'")
    ) {
      const [holdId] = values;
      const hold = seatHolds.find((h) => h.id === holdId);
      if (!hold || hold.status !== "ACTIVE" || hold.expiresAt > new Date()) {
        return 0;
      }
      hold.status = "EXPIRED";
      return 1;
    }

    if (sql.includes('UPDATE "Event"') && sql.includes('"remainingSeats" +')) {
      const [qty, eventId] = values;
      const ev = events.find((e) => e.id === eventId);
      if (!ev || ev.remainingSeats + qty > ev.capacity) return 0;
      ev.remainingSeats += qty;
      return 1;
    }

    return 0;
  }

  function makeTxClient() {
    return {
      event: {
        findMany: prisma.event.findMany,
        findUnique: prisma.event.findUnique,
        update: prisma.event.update,
      },
      seatHold: {
        findUnique: prisma.seatHold.findUnique,
        aggregate: prisma.seatHold.aggregate,
      },
      booking: {
        aggregate: prisma.booking.aggregate,
      },
      inventoryAuditLog: {
        create: prisma.inventoryAuditLog.create,
      },
      $queryRaw: async (strings, ...values) => runRawQuery(strings, ...values),
      $executeRaw: async (strings, ...values) =>
        runRawExecute(strings, ...values),
    };
  }

  before(async () => {
    prisma.user.findUnique = async ({ where }) =>
      users.find((u) => u.id === where.id) || null;

    prisma.event.findMany = async () =>
      [...events].sort((a, b) => a.id - b.id).map((e) => ({ ...e }));

    prisma.event.findUnique = async ({ where }) => {
      const found = events.find((e) => e.id === where.id);
      return found ? { ...found } : null;
    };

    prisma.event.update = async ({ where, data }) => {
      const idx = events.findIndex((e) => e.id === where.id);
      if (idx === -1) throw new Error("Not found");
      events[idx] = { ...events[idx], ...data };
      return { ...events[idx] };
    };

    prisma.seatHold.findUnique = async ({ where }) => {
      const found = seatHolds.find((h) => h.id === where.id);
      return found ? { ...found } : null;
    };

    prisma.seatHold.aggregate = async ({ where }) => {
      const gtDate = where.expiresAt?.gt || new Date();
      const sum = seatHolds
        .filter(
          (h) =>
            h.eventId === where.eventId &&
            h.status === where.status &&
            h.expiresAt > gtDate
        )
        .reduce((acc, h) => acc + h.quantity, 0);
      return { _sum: { quantity: sum || null } };
    };

    prisma.booking.aggregate = async ({ where }) => {
      const sum = bookings
        .filter((b) => b.eventId === where.eventId && b.status === where.status)
        .reduce((acc, b) => acc + b.quantity, 0);
      return { _sum: { quantity: sum || null } };
    };

    prisma.inventoryAuditLog.create = async ({ data }) => {
      const created = {
        id: nextAuditId++,
        ...data,
        createdAt: new Date(),
      };
      auditLogs.push(created);
      return { ...created };
    };

    prisma.inventoryAuditLog.findMany = async ({ where }) =>
      auditLogs
        .filter((l) => (where.eventId ? l.eventId === where.eventId : true))
        .map((l) => ({
          ...l,
          event: events.find((e) => e.id === l.eventId) || null,
        }));

    prisma.inventoryAuditLog.count = async ({ where }) =>
      auditLogs.filter((l) => (where.eventId ? l.eventId === where.eventId : true))
        .length;

    prisma.$queryRaw = async (strings, ...values) => runRawQuery(strings, ...values);
    prisma.$executeRaw = async (strings, ...values) =>
      runRawExecute(strings, ...values);
    prisma.$transaction = async (fn) => fn(makeTxClient());

    adminToken = jwt.sign(
      { userId: 1, email: "admin@university.edu", role: "ADMIN" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );
    studentToken = jwt.sign(
      { userId: 2, email: "student@university.edu", role: "STUDENT" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    holdWorker.stopHoldExpirationWorker();
    prisma.user.findUnique = originals.userFindUnique;
    prisma.event.findMany = originals.eventFindMany;
    prisma.event.findUnique = originals.eventFindUnique;
    prisma.event.update = originals.eventUpdate;
    prisma.seatHold.findUnique = originals.seatHoldFindUnique;
    prisma.seatHold.aggregate = originals.seatHoldAggregate;
    prisma.booking.aggregate = originals.bookingAggregate;
    prisma.inventoryAuditLog.create = originals.auditCreate;
    prisma.inventoryAuditLog.findMany = originals.auditFindMany;
    prisma.inventoryAuditLog.count = originals.auditCount;
    prisma.$queryRaw = originals.queryRaw;
    prisma.$executeRaw = originals.executeRaw;
    prisma.$transaction = originals.transaction;
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("1. starts a singleton scheduler without duplicate timers and cleans up cleanly", () => {
    const stop1 = holdWorker.startHoldExpirationWorker(60000, {
      runImmediately: false,
    });
    const stop2 = holdWorker.startHoldExpirationWorker(60000, {
      runImmediately: false,
    });
    assert.equal(holdWorker.isWorkerRunning(), true);
    assert.equal(stop1, stop2);

    stop1();
    assert.equal(holdWorker.isWorkerRunning(), false);
  });

  it("2. worker expires overdue hold once, leaves confirmed bookings intact, and handles repeated/simultaneous runs", async () => {
    // Run two worker passes simultaneously against the same overdue hold (#2, 4 seats)
    const [resA, resB] = await Promise.all([
      holdService.expireOverdueHolds(),
      holdService.expireOverdueHolds(),
    ]);

    const totalExpired = resA.expiredCount + resB.expiredCount;
    const totalReleased = resA.releasedSeatsTotal + resB.releasedSeatsTotal;
    assert.equal(totalExpired, 1);
    assert.equal(totalReleased, 4);
    assert.equal(seatHolds[1].status, "EXPIRED");
    assert.equal(events[0].remainingSeats, 12);

    // Confirmed hold (#3) and confirmed booking (#1) are untouched
    assert.equal(seatHolds[2].status, "CONFIRMED");
    assert.equal(bookings[0].status, "CONFIRMED");

    // Repeated worker cycle releases 0 additional seats
    const thirdRun = await holdWorker.runExpirationCycle();
    assert.equal(thirdRun.expiredCount, 0);
    assert.equal(thirdRun.releasedSeatsTotal, 0);
    assert.equal(events[0].remainingSeats, 12);
  });

  it("3. logs failed worker cycles safely without crashing", async () => {
    const prevQueryRaw = prisma.$queryRaw;
    prisma.$queryRaw = async () => {
      throw new Error("Simulated database timeout");
    };

    const failedCycle = await holdWorker.runExpirationCycle();
    assert.equal(failedCycle.failed, true);
    assert.match(failedCycle.errorMessage, /Simulated database timeout/);

    prisma.$queryRaw = prevQueryRaw;
  });

  it("4. protects reconciliation and audit endpoints from non-admin users", async () => {
    const unauthRes = await fetch(`${baseUrl}/api/admin/inventory/reconciliation`);
    assert.equal(unauthRes.status, 401);

    const studentRes = await fetch(`${baseUrl}/api/admin/inventory/reconciliation`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.equal(studentRes.status, 403);

    const studentCorrectRes = await fetch(
      `${baseUrl}/api/admin/inventory/reconciliation/2/correct`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${studentToken}`,
        },
        body: JSON.stringify({ reason: "Student should not be allowed" }),
      }
    );
    assert.equal(studentCorrectRes.status, 403);
  });

  it("5. generates reconciliation report accurately, detects mismatch without auto-overwriting", async () => {
    const res = await fetch(`${baseUrl}/api/admin/inventory/reconciliation`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.summary.totalEvents, 2);
    assert.equal(data.summary.consistentCount, 1);
    assert.equal(data.summary.mismatchCount, 1);

    const event1Report = data.report.find((r) => r.eventId === 1);
    assert.equal(event1Report.storedRemainingSeats, 12);
    assert.equal(event1Report.calculatedRemainingSeats, 12);
    assert.equal(event1Report.activeHeldSeats, 3);
    assert.equal(event1Report.confirmedBookedSeats, 5);
    assert.equal(event1Report.difference, 0);
    assert.equal(event1Report.consistencyStatus, "CONSISTENT");

    const event2Report = data.report.find((r) => r.eventId === 2);
    assert.equal(event2Report.storedRemainingSeats, 20);
    assert.equal(event2Report.calculatedRemainingSeats, 26);
    assert.equal(event2Report.difference, -6);
    assert.equal(event2Report.consistencyStatus, "MISMATCH");

    // Report must NOT silently modify stored remainingSeats
    assert.equal(events[1].remainingSeats, 20);
  });

  it("6. corrects mismatched inventory safely inside transaction and creates audit log", async () => {
    const badReasonRes = await fetch(
      `${baseUrl}/api/admin/inventory/reconciliation/2/correct`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ reason: "ok" }),
      }
    );
    assert.equal(badReasonRes.status, 400);

    const correctRes = await fetch(
      `${baseUrl}/api/admin/inventory/reconciliation/2/correct`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          reason: "Reconciled after manual DB drift investigation",
        }),
      }
    );
    const correctData = await correctRes.json();

    assert.equal(correctRes.status, 200);
    assert.equal(correctData.corrected, true);
    assert.equal(events[1].remainingSeats, 26);
    assert.equal(correctData.auditLog.previousRemaining, 20);
    assert.equal(correctData.auditLog.correctedRemaining, 26);
    assert.equal(correctData.auditLog.performedByUserId, 1);

    const logsRes = await fetch(`${baseUrl}/api/admin/inventory/audit-logs`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const logsData = await logsRes.json();
    assert.equal(logsRes.status, 200);
    assert.equal(logsData.auditLogs.length, 1);
    assert.equal(logsData.auditLogs[0].eventId, 2);
  });
});
