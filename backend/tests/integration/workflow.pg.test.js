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
    "Cannot run real PostgreSQL full workflow tests: TEST_DATABASE_URL is not configured. Use a dedicated test database, never production DATABASE_URL."
  );
  process.exit(1);
}

process.env.DATABASE_URL = dbUrl;
process.env.JWT_SECRET =
  process.env.JWT_SECRET || "integration-test-jwt-secret";

const app = require("../../src/app");

describe("SeatSync Phase 13 Real PostgreSQL E2E HTTP Workflow Tests", () => {
  const prisma = new PrismaClient();
  let server;
  let baseUrl;
  let createdUserId;
  let createdEventId;

  before(async () => {
    await prisma.$connect();

    const ev = await prisma.event.create({
      data: {
        title: "PG E2E Workflow Event",
        description: "End-to-end PostgreSQL HTTP integration event.",
        location: "Main Auditorium",
        eventDate: new Date("2028-05-01T10:00:00.000Z"),
        ticketPrice: "12.00",
        capacity: 10,
        remainingSeats: 10,
      },
    });
    createdEventId = ev.id;

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (createdEventId) {
      await prisma.booking.deleteMany({ where: { eventId: createdEventId } }).catch(() => {});
      await prisma.seatHold.deleteMany({ where: { eventId: createdEventId } }).catch(() => {});
      await prisma.event.delete({ where: { id: createdEventId } }).catch(() => {});
    }
    if (createdUserId) {
      await prisma.user.delete({ where: { id: createdUserId } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  it("completes register -> login -> hold -> confirm -> cancel -> verify PostgreSQL inventory", async () => {
    const email = `e2e-pg-${Date.now()}@university.edu`;

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "PG Flow Student",
        email,
        password: "StrongPassword123",
      }),
    });
    const regData = await regRes.json();
    assert.equal(regRes.status, 201);
    createdUserId = regData.user.id;

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "StrongPassword123" }),
    });
    const loginData = await loginRes.json();
    assert.equal(loginRes.status, 200);
    const token = loginData.token;

    const holdRes = await fetch(`${baseUrl}/api/events/${createdEventId}/holds`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ quantity: 3 }),
    });
    const holdData = await holdRes.json();
    assert.equal(holdRes.status, 201);
    assert.equal(holdData.remainingSeats, 7);

    const confirmRes = await fetch(
      `${baseUrl}/api/holds/${holdData.hold.id}/confirm`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Idempotency-Key": `pg-e2e-${Date.now()}`,
        },
      }
    );
    const confirmData = await confirmRes.json();
    assert.equal(confirmRes.status, 201);

    const cancelRes = await fetch(
      `${baseUrl}/api/bookings/${confirmData.booking.id}/cancel`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    const cancelData = await cancelRes.json();
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelData.remainingSeats, 10);

    const availRes = await fetch(
      `${baseUrl}/api/events/${createdEventId}/availability`
    );
    const availData = await availRes.json();
    assert.equal(availData.availability.remainingSeats, 10);
  });
});
