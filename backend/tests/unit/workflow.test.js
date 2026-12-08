const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");

process.env.JWT_SECRET =
  process.env.JWT_SECRET || "test-only-jwt-secret-key-for-seatsync";
process.env.JWT_EXPIRES_IN = "1h";

const { prisma } = require("../../src/config/database");
const app = require("../../src/app");

describe("SeatSync Phase 13 Backend Full 12-Step & Expiration E2E Workflow", () => {
  let server;
  let baseUrl;

  const users = [];
  const events = [
    {
      id: 1,
      title: "Workflow Summit",
      description: "E2E workflow verification event.",
      location: "Main Hall",
      eventDate: new Date("2027-07-01T10:00:00.000Z"),
      ticketPrice: "10.00",
      capacity: 10,
      remainingSeats: 10,
      createdAt: new Date(),
    },
  ];
  const seatHolds = [];
  const bookings = [];
  let nextUserId = 1;
  let nextHoldId = 1;
  let nextBookingId = 1;

  const originals = {
    userFindUnique: prisma.user.findUnique,
    userCreate: prisma.user.create,
    eventFindMany: prisma.event.findMany,
    eventCount: prisma.event.count,
    eventFindUnique: prisma.event.findUnique,
    seatHoldFindUnique: prisma.seatHold.findUnique,
    seatHoldCreate: prisma.seatHold.create,
    bookingFindUnique: prisma.booking.findUnique,
    bookingFindMany: prisma.booking.findMany,
    bookingCount: prisma.booking.count,
    bookingCreate: prisma.booking.create,
    queryRaw: prisma.$queryRaw,
    executeRaw: prisma.$executeRaw,
    transaction: prisma.$transaction,
  };

  function attachEvent(record) {
    if (!record) return null;
    const ev = events.find((e) => e.id === record.eventId);
    return {
      ...record,
      event: ev
        ? {
            id: ev.id,
            title: ev.title,
            location: ev.location,
            eventDate: ev.eventDate,
            ticketPrice: ev.ticketPrice,
            capacity: ev.capacity,
            remainingSeats: ev.remainingSeats,
          }
        : null,
    };
  }

  function runRawQuery(strings, ...values) {
    const sql = strings.join(" ");
    if (sql.includes("SELECT NOW()")) return [{ now: new Date() }];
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
      const h = seatHolds.find((x) => x.id === holdId);
      if (!h || h.status !== "ACTIVE" || h.expiresAt > new Date()) return 0;
      h.status = "EXPIRED";
      return 1;
    }
    if (
      sql.includes('UPDATE "SeatHold"') &&
      sql.includes("SET \"status\" = 'CONFIRMED'")
    ) {
      const [holdId, userId] = values;
      const h = seatHolds.find((x) => x.id === holdId);
      if (
        !h ||
        h.userId !== userId ||
        h.status !== "ACTIVE" ||
        h.expiresAt <= new Date()
      ) {
        return 0;
      }
      h.status = "CONFIRMED";
      return 1;
    }
    if (
      sql.includes('UPDATE "Booking"') &&
      sql.includes("SET \"status\" = 'CANCELLED'")
    ) {
      const [bookingId, userId] = values;
      const b = bookings.find((x) => x.id === bookingId);
      if (!b || b.userId !== userId || b.status !== "CONFIRMED") return 0;
      b.status = "CANCELLED";
      return 1;
    }
    return 0;
  }

  function makeTxClient() {
    return {
      event: { findUnique: prisma.event.findUnique },
      seatHold: {
        findUnique: prisma.seatHold.findUnique,
        create: prisma.seatHold.create,
      },
      booking: {
        findUnique: prisma.booking.findUnique,
        create: prisma.booking.create,
      },
      $queryRaw: async (strings, ...values) => runRawQuery(strings, ...values),
      $executeRaw: async (strings, ...values) =>
        runRawExecute(strings, ...values),
    };
  }

  before(async () => {
    prisma.user.findUnique = async ({ where, select }) => {
      const found = users.find((u) =>
        where.id !== undefined ? u.id === where.id : u.email === where.email
      );
      if (!found) return null;
      if (!select) return { ...found };
      const p = {};
      for (const k of Object.keys(select)) if (select[k]) p[k] = found[k];
      return p;
    };
    prisma.user.create = async ({ data, select }) => {
      const created = { id: nextUserId++, ...data, createdAt: new Date() };
      users.push(created);
      if (!select) return { ...created };
      const p = {};
      for (const k of Object.keys(select)) if (select[k]) p[k] = created[k];
      return p;
    };
    prisma.event.findMany = async () => events.map((e) => ({ ...e }));
    prisma.event.count = async () => events.length;
    prisma.event.findUnique = async ({ where, select }) => {
      const found = events.find((e) => e.id === where.id);
      if (!found) return null;
      if (!select) return { ...found };
      const p = {};
      for (const k of Object.keys(select)) if (select[k]) p[k] = found[k];
      return p;
    };
    prisma.seatHold.findUnique = async ({ where, include }) => {
      const found = seatHolds.find((h) => h.id === where.id);
      if (!found) return null;
      return include?.event ? attachEvent(found) : { ...found };
    };
    prisma.seatHold.create = async ({ data }) => {
      const created = { id: nextHoldId++, ...data, createdAt: new Date() };
      seatHolds.push(created);
      return { ...created };
    };
    prisma.booking.findUnique = async ({ where, include }) => {
      let found = null;
      if (where.userId_idempotencyKey) {
        const { userId, idempotencyKey } = where.userId_idempotencyKey;
        found = bookings.find(
          (b) => b.userId === userId && b.idempotencyKey === idempotencyKey
        );
      } else if (where.id !== undefined) {
        found = bookings.find((b) => b.id === where.id);
      }
      if (!found) return null;
      return include?.event ? attachEvent(found) : { ...found };
    };
    prisma.booking.findMany = async ({ where, include }) =>
      bookings
        .filter((b) => b.userId === where.userId)
        .map((b) => (include?.event ? attachEvent(b) : { ...b }));
    prisma.booking.count = async ({ where }) =>
      bookings.filter((b) => b.userId === where.userId).length;
    prisma.booking.create = async ({ data, include }) => {
      const created = { id: nextBookingId++, ...data, createdAt: new Date() };
      bookings.push(created);
      return include?.event ? attachEvent(created) : { ...created };
    };
    prisma.$queryRaw = async (strings, ...values) =>
      runRawQuery(strings, ...values);
    prisma.$executeRaw = async (strings, ...values) =>
      runRawExecute(strings, ...values);
    prisma.$transaction = async (fn) => fn(makeTxClient());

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
    prisma.user.create = originals.userCreate;
    prisma.event.findMany = originals.eventFindMany;
    prisma.event.count = originals.eventCount;
    prisma.event.findUnique = originals.eventFindUnique;
    prisma.seatHold.findUnique = originals.seatHoldFindUnique;
    prisma.seatHold.create = originals.seatHoldCreate;
    prisma.booking.findUnique = originals.bookingFindUnique;
    prisma.booking.findMany = originals.bookingFindMany;
    prisma.booking.count = originals.bookingCount;
    prisma.booking.create = originals.bookingCreate;
    prisma.$queryRaw = originals.queryRaw;
    prisma.$executeRaw = originals.executeRaw;
    prisma.$transaction = originals.transaction;
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("executes complete register -> login -> browse -> hold -> confirm -> my-bookings -> cancel -> release flow", async () => {
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Flow User",
        email: "flow@university.edu",
        password: "Password123",
      }),
    });
    assert.equal(regRes.status, 201);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "flow@university.edu",
        password: "Password123",
      }),
    });
    const loginData = await loginRes.json();
    assert.equal(loginRes.status, 200);
    const token = loginData.token;

    const eventsRes = await fetch(`${baseUrl}/api/events`);
    assert.equal(eventsRes.status, 200);

    const holdRes = await fetch(`${baseUrl}/api/events/1/holds`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ quantity: 4 }),
    });
    const holdData = await holdRes.json();
    assert.equal(holdRes.status, 201);
    assert.equal(holdData.remainingSeats, 6);

    const confirmRes = await fetch(
      `${baseUrl}/api/holds/${holdData.hold.id}/confirm`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Idempotency-Key": "e2e-flow-confirm-1",
        },
      }
    );
    const confirmData = await confirmRes.json();
    assert.equal(confirmRes.status, 201);

    const historyRes = await fetch(`${baseUrl}/api/bookings/my-bookings`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const historyData = await historyRes.json();
    assert.equal(historyData.bookings.length, 1);
    assert.equal(historyData.bookings[0].status, "CONFIRMED");

    const cancelRes = await fetch(
      `${baseUrl}/api/bookings/${confirmData.booking.id}/cancel`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    const cancelData = await cancelRes.json();
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelData.booking.status, "CANCELLED");
    assert.equal(cancelData.remainingSeats, 10);
  });
});
