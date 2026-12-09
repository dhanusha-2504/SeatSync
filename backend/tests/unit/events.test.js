const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET =
  process.env.JWT_SECRET || "test-only-jwt-secret-key-for-seatsync";
process.env.JWT_EXPIRES_IN = "1h";

const { prisma } = require("../../src/config/database");
const app = require("../../src/app");

describe("SeatSync Phase 5 Event Management APIs", () => {
  let server;
  let baseUrl;
  let adminToken;
  let studentToken;

  // Test-only database stand-ins used when no live PostgreSQL DB is configured
  const users = [
    { id: 1, email: "admin@university.edu", role: "ADMIN" },
    { id: 2, email: "student@university.edu", role: "STUDENT" },
  ];
  const events = [];
  const seatHolds = [];
  const bookings = [];
  let nextEventId = 1;
  let createdEventId;

  const originals = {
    userFindUnique: prisma.user.findUnique,
    eventCreate: prisma.event.create,
    eventFindMany: prisma.event.findMany,
    eventCount: prisma.event.count,
    eventFindUnique: prisma.event.findUnique,
    eventUpdate: prisma.event.update,
    eventDelete: prisma.event.delete,
    seatHoldAggregate: prisma.seatHold.aggregate,
    seatHoldCount: prisma.seatHold.count,
    seatHoldFindUnique: prisma.seatHold.findUnique,
    bookingAggregate: prisma.booking.aggregate,
    bookingCount: prisma.booking.count,
    queryRaw: prisma.$queryRaw,
    executeRaw: prisma.$executeRaw,
    transaction: prisma.$transaction,
  };

  function makeTxClient() {
    return {
      event: {
        findUnique: prisma.event.findUnique,
        update: prisma.event.update,
      },
      seatHold: {
        aggregate: prisma.seatHold.aggregate,
        findUnique: prisma.seatHold.findUnique,
      },
      booking: {
        aggregate: prisma.booking.aggregate,
      },
      $executeRaw: prisma.$executeRaw,
    };
  }

  before(async () => {
    prisma.user.findUnique = async ({ where }) =>
      users.find((u) =>
        where.id !== undefined ? u.id === where.id : u.email === where.email
      ) || null;

    prisma.event.create = async ({ data }) => {
      const created = {
        id: nextEventId++,
        ...data,
        createdAt: new Date(),
      };
      events.push(created);
      return { ...created };
    };

    prisma.event.findMany = async ({ skip = 0, take = 9 } = {}) => {
      const sorted = [...events].sort(
        (a, b) => new Date(a.eventDate) - new Date(b.eventDate)
      );
      return sorted.slice(skip, skip + take).map((e) => ({ ...e }));
    };

    prisma.event.count = async () => events.length;

    prisma.event.findUnique = async ({ where }) =>
      events.find((e) => e.id === where.id) || null;

    prisma.event.update = async ({ where, data }) => {
      const index = events.findIndex((e) => e.id === where.id);
      if (index === -1) throw new Error("Not found");
      events[index] = { ...events[index], ...data };
      return { ...events[index] };
    };

    prisma.event.delete = async ({ where }) => {
      const index = events.findIndex((e) => e.id === where.id);
      if (index === -1) throw new Error("Not found");
      const [removed] = events.splice(index, 1);
      return removed;
    };

    prisma.seatHold.aggregate = async ({ where }) => {
      const sum = seatHolds
        .filter(
          (h) =>
            h.eventId === where.eventId &&
            h.status === where.status &&
            h.expiresAt > new Date()
        )
        .reduce((acc, h) => acc + h.quantity, 0);
      return { _sum: { quantity: sum || null } };
    };

    prisma.seatHold.count = async ({ where }) =>
      seatHolds.filter(
        (h) =>
          h.eventId === where.eventId &&
          h.status === where.status &&
          h.expiresAt > new Date()
      ).length;

    prisma.booking.aggregate = async ({ where }) => {
      const sum = bookings
        .filter((b) => b.eventId === where.eventId && b.status === where.status)
        .reduce((acc, b) => acc + b.quantity, 0);
      return { _sum: { quantity: sum || null } };
    };

    prisma.booking.count = async ({ where }) =>
      bookings.filter(
        (b) => b.eventId === where.eventId && b.status === where.status
      ).length;

    prisma.seatHold.findUnique = async ({ where }) =>
      seatHolds.find((h) => h.id === where.id) || null;

    prisma.$queryRaw = async (strings, ...values) => {
      const sql = Array.isArray(strings) ? strings.join(" ") : "";
      if (sql.includes('FROM "SeatHold"')) {
        const now = new Date();
        return seatHolds
          .filter((h) => {
            if (h.status !== "ACTIVE" || h.expiresAt > now) return false;
            if (sql.includes('"eventId" =') && h.eventId !== values[0]) {
              return false;
            }
            return true;
          })
          .map((h) => ({ id: h.id }));
      }
      return [];
    };

    prisma.$executeRaw = async (strings, ...values) => {
      const sql = Array.isArray(strings) ? strings.join(" ") : "";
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
    };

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
    prisma.user.findUnique = originals.userFindUnique;
    prisma.event.create = originals.eventCreate;
    prisma.event.findMany = originals.eventFindMany;
    prisma.event.count = originals.eventCount;
    prisma.event.findUnique = originals.eventFindUnique;
    prisma.event.update = originals.eventUpdate;
    prisma.event.delete = originals.eventDelete;
    prisma.seatHold.aggregate = originals.seatHoldAggregate;
    prisma.seatHold.count = originals.seatHoldCount;
    prisma.seatHold.findUnique = originals.seatHoldFindUnique;
    prisma.booking.aggregate = originals.bookingAggregate;
    prisma.booking.count = originals.bookingCount;
    prisma.$queryRaw = originals.queryRaw;
    prisma.$executeRaw = originals.executeRaw;
    prisma.$transaction = originals.transaction;

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("1. allows admin to create an event and forces remainingSeats equal to capacity", async () => {
    const res = await fetch(`${baseUrl}/api/events`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        title: "Campus Tech Talk",
        description: "Student panel on web engineering and cloud systems.",
        location: "Main Auditorium",
        eventDate: "2027-05-10T15:00:00.000Z",
        ticketPrice: 5,
        capacity: 100,
        remainingSeats: 10, // Attempted client tamper should be ignored
      }),
    });

    const data = await res.json();
    assert.equal(res.status, 201);
    assert.equal(data.event.title, "Campus Tech Talk");
    assert.equal(data.event.capacity, 100);
    assert.equal(data.event.remainingSeats, 100);
    createdEventId = data.event.id;
  });

  it("2. rejects creating an event with past date, negative price, or non-positive capacity", async () => {
    const pastDateRes = await fetch(`${baseUrl}/api/events`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        title: "Past Event",
        description: "This date is in the past.",
        location: "Hall A",
        eventDate: "2020-01-01T10:00:00.000Z",
        ticketPrice: 5,
        capacity: 50,
      }),
    });
    assert.equal(pastDateRes.status, 400);

    const negativePriceRes = await fetch(`${baseUrl}/api/events`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        title: "Negative Price Event",
        description: "Price cannot be negative.",
        location: "Hall A",
        eventDate: "2027-06-01T10:00:00.000Z",
        ticketPrice: -3,
        capacity: 50,
      }),
    });
    assert.equal(negativePriceRes.status, 400);

    const zeroCapRes = await fetch(`${baseUrl}/api/events`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        title: "Zero Capacity Event",
        description: "Capacity must be positive.",
        location: "Hall A",
        eventDate: "2027-06-01T10:00:00.000Z",
        ticketPrice: 0,
        capacity: 0,
      }),
    });
    assert.equal(zeroCapRes.status, 400);
  });

  it("3. fetches all events with pagination metadata", async () => {
    const res = await fetch(`${baseUrl}/api/events?page=1&limit=9`);
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.events.length, 1);
    assert.equal(data.pagination.total, 1);
    assert.equal(data.events[0].title, "Campus Tech Talk");
  });

  it("4. fetches an existing event by ID", async () => {
    const res = await fetch(`${baseUrl}/api/events/${createdEventId}`);
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.event.id, createdEventId);
    assert.equal(data.event.capacity, 100);
  });

  it("5. returns 404 for nonexistent event and 400 for invalid event ID", async () => {
    const notFoundRes = await fetch(`${baseUrl}/api/events/9999`);
    assert.equal(notFoundRes.status, 404);

    const badIdRes = await fetch(`${baseUrl}/api/events/not-a-number`);
    assert.equal(badIdRes.status, 400);
  });

  it("6. rejects unauthenticated (401) and non-admin student (403) event creation/modification", async () => {
    const noTokenRes = await fetch(`${baseUrl}/api/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Unauth Event",
        description: "Missing auth token.",
        location: "Hall A",
        eventDate: "2027-06-01T10:00:00.000Z",
        ticketPrice: 0,
        capacity: 20,
      }),
    });
    assert.equal(noTokenRes.status, 401);

    const studentCreateRes = await fetch(`${baseUrl}/api/events`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${studentToken}`,
      },
      body: JSON.stringify({
        title: "Student Event",
        description: "Students cannot create admin events.",
        location: "Hall A",
        eventDate: "2027-06-01T10:00:00.000Z",
        ticketPrice: 0,
        capacity: 20,
      }),
    });
    assert.equal(studentCreateRes.status, 403);

    const studentUpdateRes = await fetch(
      `${baseUrl}/api/events/${createdEventId}`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${studentToken}`,
        },
        body: JSON.stringify({ title: "Tampered Title" }),
      }
    );
    assert.equal(studentUpdateRes.status, 403);
  });

  it("7. prevents reducing capacity below held/booked seats and updates remainingSeats when capacity grows", async () => {
    // Simulate 15 held seats and 25 confirmed booked seats (40 allocated)
    seatHolds.push({
      eventId: createdEventId,
      status: "ACTIVE",
      quantity: 15,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    bookings.push({
      eventId: createdEventId,
      status: "CONFIRMED",
      quantity: 25,
    });
    events[0].remainingSeats = 60;

    const shrinkFailRes = await fetch(
      `${baseUrl}/api/events/${createdEventId}`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ capacity: 30 }),
      }
    );
    assert.equal(shrinkFailRes.status, 409);

    const growRes = await fetch(`${baseUrl}/api/events/${createdEventId}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ capacity: 120 }),
    });
    const growData = await growRes.json();
    assert.equal(growRes.status, 200);
    assert.equal(growData.event.capacity, 120);
    assert.equal(growData.event.remainingSeats, 80);
  });

  it("8. prevents deleting an event with active holds/bookings and deletes when none exist", async () => {
    const blockedDeleteRes = await fetch(
      `${baseUrl}/api/events/${createdEventId}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert.equal(blockedDeleteRes.status, 409);

    // Clear active holds/bookings and delete cleanly
    seatHolds.length = 0;
    bookings.length = 0;

    const okDeleteRes = await fetch(
      `${baseUrl}/api/events/${createdEventId}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert.equal(okDeleteRes.status, 200);
  });

  it("9. expires overdue holds before checking capacity reduction on PUT /api/events/:id", async () => {
    const createRes = await fetch(`${baseUrl}/api/events`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        title: "Capacity Update Event",
        description: "Tests overdue hold reclamation before capacity shrink.",
        location: "Hall B",
        eventDate: "2028-06-10T10:00:00.000Z",
        ticketPrice: 10,
        capacity: 50,
      }),
    });
    const createdData = await createRes.json();
    assert.equal(createRes.status, 201);
    const evId = createdData.event.id;

    // Simulate an already-expired 30-seat hold still occupying remainingSeats (20 left)
    const evRecord = events.find((e) => e.id === evId);
    evRecord.remainingSeats = 20;
    seatHolds.push({
      id: 901,
      eventId: evId,
      status: "ACTIVE",
      quantity: 30,
      expiresAt: new Date(Date.now() - 60 * 1000),
    });

    const shrinkRes = await fetch(`${baseUrl}/api/events/${evId}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ capacity: 25 }),
    });
    const shrinkData = await shrinkRes.json();

    assert.equal(shrinkRes.status, 200);
    assert.equal(shrinkData.event.capacity, 25);
    assert.equal(shrinkData.event.remainingSeats, 25);
    assert.equal(seatHolds.find((h) => h.id === 901).status, "EXPIRED");
  });
});
