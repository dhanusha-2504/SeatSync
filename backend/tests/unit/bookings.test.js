const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET =
  process.env.JWT_SECRET || "test-only-jwt-secret-key-for-seatsync";
process.env.JWT_EXPIRES_IN = "1h";

const { prisma } = require("../../src/config/database");
const app = require("../../src/app");

describe("SeatSync Phase 8 Booking Confirmation & Idempotency Tests", () => {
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
      title: "Campus Tech Summit",
      location: "Main Hall",
      eventDate: new Date("2027-06-01T10:00:00.000Z"),
      ticketPrice: "12.50",
      capacity: 20,
      remainingSeats: 12,
    },
    {
      id: 2,
      title: "Past Orientation Meetup",
      location: "Student Union",
      eventDate: new Date("2024-01-10T10:00:00.000Z"),
      ticketPrice: "0.00",
      capacity: 50,
      remainingSeats: 40,
    },
  ];
  const seatHolds = [
    {
      id: 1,
      userId: 1,
      eventId: 1,
      quantity: 3,
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      createdAt: new Date(),
    },
    {
      id: 2,
      userId: 1,
      eventId: 1,
      quantity: 2,
      status: "ACTIVE",
      expiresAt: new Date(Date.now() - 5 * 60 * 1000), // Expired
      createdAt: new Date(),
    },
    {
      id: 3,
      userId: 1,
      eventId: 1,
      quantity: 2,
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      createdAt: new Date(),
    },
    {
      id: 4,
      userId: 1,
      eventId: 1,
      quantity: 1,
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      createdAt: new Date(),
    },
  ];
  const bookings = [];
  let nextBookingId = 1;

  const originals = {
    userFindUnique: prisma.user.findUnique,
    eventFindUnique: prisma.event.findUnique,
    seatHoldFindUnique: prisma.seatHold.findUnique,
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

    if (
      sql.includes('UPDATE "SeatHold"') &&
      sql.includes("SET \"status\" = 'CONFIRMED'")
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
      hold.status = "CONFIRMED";
      return 1;
    }

    if (
      sql.includes('UPDATE "Booking"') &&
      sql.includes("SET \"status\" = 'CANCELLED'")
    ) {
      const [bookingId, userId] = values;
      const booking = bookings.find((b) => b.id === bookingId);
      if (!booking || booking.userId !== userId || booking.status !== "CONFIRMED") {
        return 0;
      }
      booking.status = "CANCELLED";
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
      event: { findUnique: prisma.event.findUnique },
      seatHold: { findUnique: prisma.seatHold.findUnique },
      booking: {
        findUnique: prisma.booking.findUnique,
        create: prisma.booking.create,
      },
      $executeRaw: async (strings, ...values) =>
        runRawExecute(strings, ...values),
    };
  }

  before(async () => {
    prisma.user.findUnique = async ({ where }) =>
      users.find((u) => u.id === where.id) || null;

    prisma.event.findUnique = async ({ where }) =>
      events.find((e) => e.id === where.id) || null;

    prisma.seatHold.findUnique = async ({ where, include }) => {
      const found = seatHolds.find((h) => h.id === where.id);
      if (!found) return null;
      return include?.event ? attachEvent(found) : { ...found };
    };

    prisma.booking.findUnique = async ({ where, include }) => {
      let found = null;
      if (where.userId_idempotencyKey) {
        const { userId, idempotencyKey } = where.userId_idempotencyKey;
        found = bookings.find(
          (b) => b.userId === userId && b.idempotencyKey === idempotencyKey
        );
      } else if (where.seatHoldId !== undefined) {
        found = bookings.find((b) => b.seatHoldId === where.seatHoldId);
      } else if (where.id !== undefined) {
        found = bookings.find((b) => b.id === where.id);
      }
      if (!found) return null;
      return include?.event ? attachEvent(found) : { ...found };
    };

    function filterBookings(where) {
      return bookings.filter((b) => {
        if (where.userId !== undefined && b.userId !== where.userId) {
          return false;
        }
        if (where.status !== undefined && b.status !== where.status) {
          return false;
        }
        if (where.event?.eventDate) {
          const ev = events.find((e) => e.id === b.eventId);
          if (!ev) return false;
          if (
            where.event.eventDate.gte &&
            ev.eventDate < where.event.eventDate.gte
          ) {
            return false;
          }
          if (
            where.event.eventDate.lt &&
            ev.eventDate >= where.event.eventDate.lt
          ) {
            return false;
          }
        }
        return true;
      });
    }

    prisma.booking.findMany = async ({ where, include, skip = 0, take = 50 }) => {
      const filtered = filterBookings(where).sort(
        (a, b) => b.createdAt - a.createdAt || b.id - a.id
      );
      return filtered
        .slice(skip, skip + take)
        .map((b) => (include?.event ? attachEvent(b) : { ...b }));
    };

    prisma.booking.count = async ({ where }) => filterBookings(where).length;

    prisma.booking.create = async ({ data, include }) => {
      if (bookings.some((b) => b.seatHoldId === data.seatHoldId)) {
        const err = new Error("Unique constraint failed on seatHoldId");
        err.code = "P2002";
        throw err;
      }
      if (
        bookings.some(
          (b) =>
            b.userId === data.userId &&
            b.idempotencyKey === data.idempotencyKey
        )
      ) {
        const err = new Error("Unique constraint failed on userId+key");
        err.code = "P2002";
        throw err;
      }
      const created = {
        id: nextBookingId++,
        ...data,
        createdAt: new Date(),
      };
      bookings.push(created);
      return include?.event ? attachEvent(created) : { ...created };
    };

    prisma.$queryRaw = async () => [];
    prisma.$executeRaw = async (strings, ...values) =>
      runRawExecute(strings, ...values);
    prisma.$transaction = async (fn) => {
      const eventSnap = events.map((e) => ({ ...e }));
      const holdSnap = seatHolds.map((h) => ({ ...h }));
      const bookingSnap = bookings.map((b) => ({ ...b }));
      try {
        return await fn(makeTxClient());
      } catch (err) {
        events.splice(0, events.length, ...eventSnap);
        seatHolds.splice(0, seatHolds.length, ...holdSnap);
        bookings.splice(0, bookings.length, ...bookingSnap);
        throw err;
      }
    };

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

  it("1. requires Idempotency-Key header (400) and rejects confirming another user's hold (403)", async () => {
    const missingKeyRes = await fetch(`${baseUrl}/api/holds/1/confirm`, {
      method: "POST",
      headers: { Authorization: `Bearer ${user1Token}` },
    });
    assert.equal(missingKeyRes.status, 400);

    const otherUserRes = await fetch(`${baseUrl}/api/holds/1/confirm`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user2Token}`,
        "Idempotency-Key": "bob-key-1",
      },
    });
    assert.equal(otherUserRes.status, 403);
  });

  it("2. confirms a valid active hold, updates status to CONFIRMED, and keeps remainingSeats unchanged", async () => {
    const seatsBefore = events[0].remainingSeats;

    const res = await fetch(`${baseUrl}/api/holds/1/confirm`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user1Token}`,
        "Idempotency-Key": "confirm-hold-1-key",
      },
    });
    const data = await res.json();

    assert.equal(res.status, 201);
    assert.equal(data.booking.id, 1);
    assert.equal(data.booking.eventId, 1);
    assert.equal(data.booking.eventName, "Campus Tech Summit");
    assert.equal(data.booking.quantity, 3);
    assert.equal(data.booking.status, "CONFIRMED");
    assert.ok(data.booking.createdAt);

    assert.equal(seatHolds[0].status, "CONFIRMED");
    assert.equal(events[0].remainingSeats, seatsBefore);
  });

  it("3. returns the original booking on duplicate request with the same Idempotency-Key", async () => {
    const retryRes = await fetch(`${baseUrl}/api/holds/1/confirm`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user1Token}`,
        "Idempotency-Key": "confirm-hold-1-key",
      },
    });
    const retryData = await retryRes.json();

    assert.equal(retryRes.status, 200);
    assert.equal(retryData.booking.id, 1);
    assert.equal(bookings.length, 1);
  });

  it("4. rejects reusing the same Idempotency-Key for a different hold (409)", async () => {
    const res = await fetch(`${baseUrl}/api/holds/3/confirm`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user1Token}`,
        "Idempotency-Key": "confirm-hold-1-key",
      },
    });
    const data = await res.json();

    assert.equal(res.status, 409);
    assert.match(data.message, /different seat hold/i);
    assert.equal(bookings.length, 1);
  });

  it("5. rejects confirming an expired hold (409) and transitions it to EXPIRED", async () => {
    const res = await fetch(`${baseUrl}/api/holds/2/confirm`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user1Token}`,
        "Idempotency-Key": "confirm-expired-hold-2",
      },
    });
    const data = await res.json();

    assert.equal(res.status, 409);
    assert.match(data.message, /expired/i);
    assert.equal(seatHolds[1].status, "EXPIRED");
    // Expired hold's 2 seats were released (12 -> 14)
    assert.equal(events[0].remainingSeats, 14);
  });

  it("6. allows only one booking under simultaneous confirmation requests with the same key", async () => {
    const [resA, resB] = await Promise.all([
      fetch(`${baseUrl}/api/holds/3/confirm`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${user1Token}`,
          "Idempotency-Key": "confirm-hold-3-concurrent",
        },
      }),
      fetch(`${baseUrl}/api/holds/3/confirm`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${user1Token}`,
          "Idempotency-Key": "confirm-hold-3-concurrent",
        },
      }),
    ]);

    const [dataA, dataB] = await Promise.all([resA.json(), resB.json()]);
    assert.ok([200, 201].includes(resA.status));
    assert.ok([200, 201].includes(resB.status));
    assert.equal(dataA.booking.id, dataB.booking.id);
    assert.equal(
      bookings.filter((b) => b.seatHoldId === 3).length,
      1
    );
  });

  it("7. rejects confirming an already-confirmed hold with a different key (one booking per hold)", async () => {
    const res = await fetch(`${baseUrl}/api/holds/3/confirm`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user1Token}`,
        "Idempotency-Key": "brand-new-key-for-hold-3",
      },
    });
    assert.equal(res.status, 409);
    assert.equal(bookings.filter((b) => b.seatHoldId === 3).length, 1);
  });

  it("8. cancels a CONFIRMED booking, releases exact seats, keeps record and CONFIRMED hold", async () => {
    const seatsBefore = events[0].remainingSeats; // 14

    const res = await fetch(`${baseUrl}/api/bookings/1/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${user1Token}` },
    });
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.booking.id, 1);
    assert.equal(data.booking.status, "CANCELLED");
    assert.equal(data.remainingSeats, seatsBefore + 3);
    assert.equal(events[0].remainingSeats, seatsBefore + 3);

    // Record is kept for history & SeatHold remains CONFIRMED (never reverted to ACTIVE)
    assert.equal(bookings[0].status, "CANCELLED");
    assert.equal(seatHolds[0].status, "CONFIRMED");
  });

  it("9. rejects cancelling an already-cancelled booking without releasing seats again", async () => {
    const seatsBefore = events[0].remainingSeats; // 17

    const res = await fetch(`${baseUrl}/api/bookings/1/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${user1Token}` },
    });
    const data = await res.json();

    assert.equal(res.status, 409);
    assert.match(data.message, /already cancelled/i);
    assert.equal(events[0].remainingSeats, seatsBefore);
  });

  it("10. rejects cancelling another user's booking (403) and nonexistent booking (404)", async () => {
    const seatsBefore = events[0].remainingSeats;

    const otherUserRes = await fetch(`${baseUrl}/api/bookings/2/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${user2Token}` },
    });
    assert.equal(otherUserRes.status, 403);

    const missingRes = await fetch(`${baseUrl}/api/bookings/999/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${user1Token}` },
    });
    assert.equal(missingRes.status, 404);
    assert.equal(events[0].remainingSeats, seatsBefore);
  });

  it("11. releases seats exactly once under two simultaneous cancellation requests", async () => {
    const seatsBefore = events[0].remainingSeats; // 17 (booking #2 is for 2 seats)

    const [resA, resB] = await Promise.all([
      fetch(`${baseUrl}/api/bookings/2/cancel`, {
        method: "POST",
        headers: { Authorization: `Bearer ${user1Token}` },
      }),
      fetch(`${baseUrl}/api/bookings/2/cancel`, {
        method: "POST",
        headers: { Authorization: `Bearer ${user1Token}` },
      }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    assert.deepEqual(statuses, [200, 409]);
    assert.equal(events[0].remainingSeats, seatsBefore + 2);
  });

  it("12. lists cancelled and confirmed bookings in GET /api/bookings for history", async () => {
    const res = await fetch(`${baseUrl}/api/bookings`, {
      headers: { Authorization: `Bearer ${user1Token}` },
    });
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.bookings.length, 2);
    assert.ok(data.bookings.every((b) => b.status === "CANCELLED"));
  });

  it("13. prevents releasing seats if remainingSeats would exceed event capacity", async () => {
    // Booking #3 claims 2 seats while event already has capacity 20, remainingSeats 19
    bookings.push({
      id: 3,
      userId: 1,
      eventId: 1,
      seatHoldId: 4,
      quantity: 2,
      status: "CONFIRMED",
      idempotencyKey: "edge-case-key",
      createdAt: new Date(),
    });

    const res = await fetch(`${baseUrl}/api/bookings/3/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${user1Token}` },
    });
    assert.equal(res.status, 409);
    assert.equal(events[0].remainingSeats, 19);
    assert.ok(events[0].remainingSeats <= events[0].capacity);
  });

  it("14. rejects unauthenticated access to GET /api/bookings/my-bookings (401)", async () => {
    const res = await fetch(`${baseUrl}/api/bookings/my-bookings`);
    assert.equal(res.status, 401);
  });

  it("15. enforces user privacy: Bob sees 0 bookings even if ?userId=1 is sent", async () => {
    const res = await fetch(`${baseUrl}/api/bookings/my-bookings?userId=1`, {
      headers: { Authorization: `Bearer ${user2Token}` },
    });
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.bookings.length, 0);
    assert.equal(data.pagination.total, 0);
  });

  it("16. returns full booking fields, filters by status & timeframe, and sorts newest first", async () => {
    // Add a past-event booking with earlier timestamp for Alice
    bookings.push({
      id: 4,
      userId: 1,
      eventId: 2,
      seatHoldId: 99,
      quantity: 2,
      status: "CONFIRMED",
      idempotencyKey: "past-event-key",
      createdAt: new Date("2025-01-01T00:00:00.000Z"),
    });

    const confirmedRes = await fetch(
      `${baseUrl}/api/bookings/my-bookings?status=CONFIRMED`,
      { headers: { Authorization: `Bearer ${user1Token}` } }
    );
    const confirmedData = await confirmedRes.json();
    assert.equal(confirmedRes.status, 200);
    assert.equal(confirmedData.bookings.length, 2);
    assert.ok(confirmedData.bookings.every((b) => b.status === "CONFIRMED"));
    // Newest first (id 3 created in 2026 before id 4 from 2025)
    assert.equal(confirmedData.bookings[0].id, 3);
    assert.equal(confirmedData.bookings[0].ticketPrice, 12.5);
    assert.equal(confirmedData.bookings[0].eventLocation, "Main Hall");

    const cancelledRes = await fetch(
      `${baseUrl}/api/bookings/my-bookings?status=CANCELLED`,
      { headers: { Authorization: `Bearer ${user1Token}` } }
    );
    const cancelledData = await cancelledRes.json();
    assert.equal(cancelledRes.status, 200);
    assert.equal(cancelledData.bookings.length, 2);
    assert.ok(cancelledData.bookings.every((b) => b.status === "CANCELLED"));

    const pastRes = await fetch(
      `${baseUrl}/api/bookings/my-bookings?timeframe=PAST`,
      { headers: { Authorization: `Bearer ${user1Token}` } }
    );
    const pastData = await pastRes.json();
    assert.equal(pastRes.status, 200);
    assert.equal(pastData.bookings.length, 1);
    assert.equal(pastData.bookings[0].eventName, "Past Orientation Meetup");

    const badFilterRes = await fetch(
      `${baseUrl}/api/bookings/my-bookings?status=UNKNOWN`,
      { headers: { Authorization: `Bearer ${user1Token}` } }
    );
    assert.equal(badFilterRes.status, 400);
  });

  it("17. paginates booking history and preserves cancelled bookings after cancellation", async () => {
    const pageRes = await fetch(
      `${baseUrl}/api/bookings/my-bookings?page=1&limit=2`,
      { headers: { Authorization: `Bearer ${user1Token}` } }
    );
    const pageData = await pageRes.json();
    assert.equal(pageRes.status, 200);
    assert.equal(pageData.bookings.length, 2);
    assert.equal(pageData.pagination.total, 4);
    assert.equal(pageData.pagination.totalPages, 2);

    // Cancel past booking #4 and verify it remains visible in history as CANCELLED
    const cancelRes = await fetch(`${baseUrl}/api/bookings/4/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${user1Token}` },
    });
    assert.equal(cancelRes.status, 200);

    const historyRes = await fetch(
      `${baseUrl}/api/bookings/my-bookings?status=CANCELLED`,
      { headers: { Authorization: `Bearer ${user1Token}` } }
    );
    const historyData = await historyRes.json();
    assert.equal(historyData.bookings.some((b) => b.id === 4), true);
  });
});
