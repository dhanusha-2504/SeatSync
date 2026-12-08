const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");

const { prisma } = require("../../src/config/database");
const inventoryService = require("../../src/services/inventory.service");
const app = require("../../src/app");

describe("SeatSync Phase 6 Availability & Inventory Unit/API Tests", () => {
  let server;
  let baseUrl;

  const events = [
    { id: 1, title: "Open Event", capacity: 10, remainingSeats: 10 },
    { id: 2, title: "Limited Event", capacity: 20, remainingSeats: 4 },
    { id: 3, title: "Sold Out Event", capacity: 15, remainingSeats: 0 },
  ];

  const originals = {
    eventFindUnique: prisma.event.findUnique,
    executeRaw: prisma.$executeRaw,
    queryRaw: prisma.$queryRaw,
    transaction: prisma.$transaction,
  };

  // Simulates PostgreSQL row-level serialized conditional UPDATE semantics
  function makeTxClient() {
    return {
      event: {
        findUnique: prisma.event.findUnique,
      },
      $executeRaw: async (strings, ...values) => {
        const sql = strings.join(" ");
        if (sql.includes('"remainingSeats" -')) {
          const [qty, eventId] = values;
          const ev = events.find((e) => e.id === eventId);
          if (!ev || ev.remainingSeats < qty) return 0;
          ev.remainingSeats -= qty;
          return 1;
        }
        if (sql.includes('"remainingSeats" +')) {
          const [qty, eventId] = values;
          const ev = events.find((e) => e.id === eventId);
          if (!ev || ev.remainingSeats + qty > ev.capacity) return 0;
          ev.remainingSeats += qty;
          return 1;
        }
        return 0;
      },
    };
  }

  before(async () => {
    prisma.event.findUnique = async ({ where, select }) => {
      const found = events.find((e) => e.id === where.id);
      if (!found) return null;
      if (!select) return { ...found };
      const projected = {};
      for (const key of Object.keys(select)) {
        if (select[key]) projected[key] = found[key];
      }
      return projected;
    };

    prisma.$queryRaw = async () => [];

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
    prisma.event.findUnique = originals.eventFindUnique;
    prisma.$executeRaw = originals.executeRaw;
    prisma.$queryRaw = originals.queryRaw;
    prisma.$transaction = originals.transaction;
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("1. returns AVAILABLE status and real counts for event with seats", async () => {
    const res = await fetch(`${baseUrl}/api/events/1/availability`);
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.availability.eventId, 1);
    assert.equal(data.availability.totalCapacity, 10);
    assert.equal(data.availability.remainingSeats, 10);
    assert.equal(data.availability.availabilityStatus, "AVAILABLE");
    assert.equal(data.availability.isAvailable, true);
  });

  it("2. returns LIMITED status when 1..5 seats remain and SOLD_OUT when 0 remain", async () => {
    const limitedRes = await fetch(`${baseUrl}/api/events/2/availability`);
    const limitedData = await limitedRes.json();
    assert.equal(limitedRes.status, 200);
    assert.equal(limitedData.availability.availabilityStatus, "LIMITED");
    assert.equal(limitedData.availability.isAvailable, true);

    const soldOutRes = await fetch(`${baseUrl}/api/events/3/availability`);
    const soldOutData = await soldOutRes.json();
    assert.equal(soldOutRes.status, 200);
    assert.equal(soldOutData.availability.remainingSeats, 0);
    assert.equal(soldOutData.availability.availabilityStatus, "SOLD_OUT");
    assert.equal(soldOutData.availability.isAvailable, false);
  });

  it("3. returns 404 for unknown event and 400 for invalid event ID", async () => {
    const missingRes = await fetch(`${baseUrl}/api/events/999/availability`);
    assert.equal(missingRes.status, 404);

    const badIdRes = await fetch(`${baseUrl}/api/events/abc/availability`);
    assert.equal(badIdRes.status, 400);
  });

  it("4. rejects invalid seat quantities (0, negative, decimal, non-numeric)", async () => {
    for (const invalidQty of [0, -3, 1.5, "abc", null, "", true]) {
      await assert.rejects(
        () => inventoryService.reserveSeats({ eventId: 1, quantity: invalidQty }),
        (err) => err.statusCode === 400
      );
    }
  });

  it("5. rejects reservation exceeding remainingSeats and zero-seat event", async () => {
    await assert.rejects(
      () => inventoryService.reserveSeats({ eventId: 2, quantity: 5 }),
      (err) =>
        err.statusCode === 409 && err.message === "Not enough seats available."
    );

    await assert.rejects(
      () => inventoryService.reserveSeats({ eventId: 3, quantity: 1 }),
      (err) =>
        err.statusCode === 409 && err.message === "Not enough seats available."
    );
  });

  it("6. prevents releasing seats above capacity and keeps atomic reserve/release consistent", async () => {
    await assert.rejects(
      () => inventoryService.releaseSeats({ eventId: 1, quantity: 1 }),
      (err) => err.statusCode === 409
    );

    const attempts = Array.from({ length: 8 }, () =>
      inventoryService.reserveSeats({ eventId: 1, quantity: 2 })
    );
    const results = await Promise.allSettled(attempts);
    const successes = results.filter((r) => r.status === "fulfilled").length;
    const failures = results.filter((r) => r.status === "rejected").length;

    assert.equal(successes, 5);
    assert.equal(failures, 3);
    assert.equal(events[0].remainingSeats, 0);

    await inventoryService.releaseSeats({ eventId: 1, quantity: 4 });
    assert.equal(events[0].remainingSeats, 4);
  });
});
