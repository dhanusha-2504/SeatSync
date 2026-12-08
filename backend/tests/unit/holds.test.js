const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET =
  process.env.JWT_SECRET || "test-only-jwt-secret-key-for-seatsync";
process.env.JWT_EXPIRES_IN = "1h";

const { prisma } = require("../../src/config/database");
const holdService = require("../../src/services/hold.service");
const app = require("../../src/app");

describe("SeatSync Phase 7 Seat Hold & TTL Unit/API Tests", () => {
  let server;
  let baseUrl;
  let user1Token;
  let user2Token;

  const users = [
    { id: 1, email: "alice@university.edu", role: "STUDENT" },
    { id: 2, email: "bob@university.edu", role: "STUDENT" },
  ];
  const events = [
    {
      id: 1,
      title: "Hackathon",
      location: "Main Hall",
      eventDate: new Date("2027-06-01T10:00:00.000Z"),
      capacity: 10,
      remainingSeats: 10,
    },
    {
      id: 2,
      title: "Last Seat Concert",
      location: "Lawn",
      eventDate: new Date("2027-06-02T18:00:00.000Z"),
      capacity: 5,
      remainingSeats: 2,
    },
  ];
  const seatHolds = [];
  let nextHoldId = 1;

  const originals = {
    userFindUnique: prisma.user.findUnique,
    eventFindUnique: prisma.event.findUnique,
    seatHoldFindUnique: prisma.seatHold.findUnique,
    seatHoldFindMany: prisma.seatHold.findMany,
    seatHoldCreate: prisma.seatHold.create,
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
          if (sql.includes('"userId" =') && h.userId !== values[0]) return false;
          return true;
        })
        .map((h) => ({ id: h.id }));
    }

    return [];
  }

  function runRawExecute(strings, ...values) {
    const sql = strings.join(" ");

    if (sql.includes('UPDATE "Event"') && sql.includes('"remainingSeats" -')) {
      const [qty, eventId] = values;
      const ev = events.find((e) => e.id === eventId);
      if (!ev || ev.remainingSeats < qty) return 0;
      ev.remainingSeats -= qty;
      return 1;
    }

    if (sql.includes('UPDATE "Event"') && sql.includes('"remainingSeats" +')) {
      const [qty, eventId] = values;
      const ev = events.find((e) => e.id === eventId);
      if (!ev || ev.remainingSeats + qty > ev.capacity) return 0;
      ev.remainingSeats += qty;
      return 1;
    }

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

    if (
      sql.includes('UPDATE "SeatHold"') &&
      sql.includes("SET \"status\" = 'CANCELLED'")
    ) {
      const [holdId, userId] = values;
      const hold = seatHolds.find((h) => h.id === holdId);
      if (
        !hold ||
        hold.userId !== userId ||
        hold.status !== "ACTIVE" ||
        hold.expiresAt <= new Date()
      ) {
        return 0;
      }
      hold.status = "CANCELLED";
      return 1;
    }

    return 0;
  }

  function makeTxClient() {
    return {
      event: {
        findUnique: prisma.event.findUnique,
      },
      seatHold: {
        findUnique: prisma.seatHold.findUnique,
        create: prisma.seatHold.create,
      },
      $queryRaw: async (strings, ...values) => runRawQuery(strings, ...values),
      $executeRaw: async (strings, ...values) =>
        runRawExecute(strings, ...values),
    };
  }

  before(async () => {
    prisma.user.findUnique = async ({ where }) =>
      users.find((u) => u.id === where.id) || null;

    prisma.event.findUnique = async ({ where, select }) => {
      const found = events.find((e) => e.id === where.id);
      if (!found) return null;
      if (!select) return { ...found };
      const projected = {};
      for (const k of Object.keys(select)) {
        if (select[k]) projected[k] = found[k];
      }
      return projected;
    };

    prisma.seatHold.findUnique = async ({ where, include, select }) => {
      const found = seatHolds.find((h) => h.id === where.id);
      if (!found) return null;
      const result = { ...found };
      if (include?.event) {
        const ev = events.find((e) => e.id === found.eventId);
        result.event = ev
          ? {
              id: ev.id,
              title: ev.title,
              location: ev.location,
              eventDate: ev.eventDate,
            }
          : null;
      }
      if (!select) return result;
      const projected = {};
      for (const k of Object.keys(select)) {
        if (select[k]) projected[k] = result[k];
      }
      return projected;
    };

    prisma.seatHold.findMany = async ({ where }) =>
      seatHolds
        .filter((h) => h.userId === where.userId)
        .map((h) => ({
          ...h,
          event: events.find((e) => e.id === h.eventId) || null,
        }));

    prisma.seatHold.create = async ({ data }) => {
      const created = {
        id: nextHoldId++,
        ...data,
        createdAt: new Date(),
      };
      seatHolds.push(created);
      return { ...created };
    };

    prisma.$queryRaw = async (strings, ...values) =>
      runRawQuery(strings, ...values);
    prisma.$executeRaw = async (strings, ...values) =>
      runRawExecute(strings, ...values);
    prisma.$transaction = async (fn) => fn(makeTxClient());

    user1Token = jwt.sign(
      { userId: 1, email: "alice@university.edu", role: "STUDENT" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );
    user2Token = jwt.sign(
      { userId: 2, email: "bob@university.edu", role: "STUDENT" },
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
    prisma.user.findUnique = originals.userFindUnique;
    prisma.event.findUnique = originals.eventFindUnique;
    prisma.seatHold.findUnique = originals.seatHoldFindUnique;
    prisma.seatHold.findMany = originals.seatHoldFindMany;
    prisma.seatHold.create = originals.seatHoldCreate;
    prisma.$queryRaw = originals.queryRaw;
    prisma.$executeRaw = originals.executeRaw;
    prisma.$transaction = originals.transaction;
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("1. creates an ACTIVE 10-minute seat hold and decreases Event.remainingSeats", async () => {
    const res = await fetch(`${baseUrl}/api/events/1/holds`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${user1Token}`,
      },
      body: JSON.stringify({ quantity: 3, userId: 999 }),
    });

    const data = await res.json();
    assert.equal(res.status, 201);
    assert.equal(data.hold.status, "ACTIVE");
    assert.equal(data.hold.quantity, 3);
    assert.equal(data.remainingSeats, 7);
    assert.equal(events[0].remainingSeats, 7);

    const ttlMs =
      new Date(data.hold.expiresAt).getTime() -
      new Date(data.hold.createdAt).getTime();
    assert.ok(ttlMs >= 9 * 60 * 1000 && ttlMs <= 11 * 60 * 1000);

    // Ensure forged userId in body was ignored
    assert.equal(seatHolds[0].userId, 1);
  });

  it("2. rejects unauthenticated hold creation (401) and cross-user access (403)", async () => {
    const unauthRes = await fetch(`${baseUrl}/api/events/1/holds`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quantity: 1 }),
    });
    assert.equal(unauthRes.status, 401);

    const forbiddenRes = await fetch(`${baseUrl}/api/holds/1`, {
      headers: { Authorization: `Bearer ${user2Token}` },
    });
    assert.equal(forbiddenRes.status, 403);
  });

  it("3. rejects invalid seat quantities and insufficient remaining seats", async () => {
    for (const invalid of [0, -2, 1.5, "two"]) {
      const badRes = await fetch(`${baseUrl}/api/events/1/holds`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${user1Token}`,
        },
        body: JSON.stringify({ quantity: invalid }),
      });
      assert.equal(badRes.status, 400);
    }

    const overRes = await fetch(`${baseUrl}/api/events/1/holds`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${user1Token}`,
      },
      body: JSON.stringify({ quantity: 8 }),
    });
    const overData = await overRes.json();
    assert.equal(overRes.status, 409);
    assert.equal(overData.message, "Not enough seats available.");
  });

  it("4. expires overdue holds, releases seats once, and prevents double-release", async () => {
    // Move hold #1 expiration into the past to simulate TTL expiry
    seatHolds[0].expiresAt = new Date(Date.now() - 1000);

    const firstRun = await holdService.expireOverdueHolds();
    assert.equal(firstRun.expiredCount, 1);
    assert.equal(firstRun.releasedSeatsTotal, 3);
    assert.equal(seatHolds[0].status, "EXPIRED");
    assert.equal(events[0].remainingSeats, 10);

    // Second expiration call on the same hold must release 0 seats
    const secondRun = await holdService.expireSingleHold(1);
    assert.equal(secondRun.expired, false);
    assert.equal(secondRun.releasedSeats, 0);
    assert.equal(events[0].remainingSeats, 10);
  });

  it("5. allows only one user when two users simultaneously hold the last seats", async () => {
    const [res1, res2] = await Promise.all([
      fetch(`${baseUrl}/api/events/2/holds`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${user1Token}`,
        },
        body: JSON.stringify({ quantity: 2 }),
      }),
      fetch(`${baseUrl}/api/events/2/holds`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${user2Token}`,
        },
        body: JSON.stringify({ quantity: 2 }),
      }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    assert.deepEqual(statuses, [201, 409]);
    assert.equal(events[1].remainingSeats, 0);
  });

  it("6. prevents double release under simultaneous expiration and user cancellation", async () => {
    // Create a fresh 4-seat hold on event 1 (remainingSeats: 10 -> 6)
    const createRes = await fetch(`${baseUrl}/api/events/1/holds`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${user1Token}`,
      },
      body: JSON.stringify({ quantity: 4 }),
    });
    const created = await createRes.json();
    const holdId = created.hold.id;
    assert.equal(events[0].remainingSeats, 6);

    // Force it overdue right as user attempts to cancel simultaneously with worker
    const targetHold = seatHolds.find((h) => h.id === holdId);
    targetHold.expiresAt = new Date(Date.now() - 500);

    const [expireResult, cancelResult] = await Promise.allSettled([
      holdService.expireSingleHold(holdId),
      holdService.cancelSeatHold({ holdId, userId: 1 }),
    ]);

    // Expiration succeeds; cancellation rejects with 409; seats released ONCE (6 -> 10)
    assert.equal(expireResult.status, "fulfilled");
    assert.equal(expireResult.value.releasedSeats, 4);
    assert.equal(cancelResult.status, "rejected");
    assert.equal(cancelResult.reason.statusCode, 409);
    assert.equal(events[0].remainingSeats, 10);
  });
});
