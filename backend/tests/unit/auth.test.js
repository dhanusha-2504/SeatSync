const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");

// Configure a test-only JWT secret before loading app modules
process.env.JWT_SECRET =
  process.env.JWT_SECRET || "test-only-jwt-secret-key-for-seatsync";
process.env.JWT_EXPIRES_IN = "1h";

const { prisma } = require("../../src/config/database");
const app = require("../../src/app");

describe("SeatSync Phase 4 Authentication APIs", () => {
  let server;
  let baseUrl;
  let savedToken = "";

  // Test-only in-memory stand-in for Prisma's user delegate when no live DB is connected
  const testUsers = [];
  let nextUserId = 1;
  const originalFindUnique = prisma.user.findUnique;
  const originalCreate = prisma.user.create;

  before(async () => {
    prisma.user.findUnique = async ({ where, select }) => {
      const found = testUsers.find((u) =>
        where.id !== undefined ? u.id === where.id : u.email === where.email
      );
      if (!found) return null;
      if (!select) return { ...found };

      const projected = {};
      for (const key of Object.keys(select)) {
        if (select[key]) projected[key] = found[key];
      }
      return projected;
    };

    prisma.user.create = async ({ data, select }) => {
      const duplicate = testUsers.find((u) => u.email === data.email);
      if (duplicate) {
        const err = new Error("Unique constraint failed");
        err.code = "P2002";
        throw err;
      }

      const created = {
        id: nextUserId++,
        name: data.name,
        email: data.email,
        passwordHash: data.passwordHash,
        role: data.role || "STUDENT",
        createdAt: new Date(),
      };
      testUsers.push(created);

      if (!select) return { ...created };
      const projected = {};
      for (const key of Object.keys(select)) {
        if (select[key]) projected[key] = created[key];
      }
      return projected;
    };

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    prisma.user.findUnique = originalFindUnique;
    prisma.user.create = originalCreate;
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("1. registers a new user, hashes password with bcrypt, and omits passwordHash", async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "  Alex Johnson  ",
        email: "  Alex@University.edu ",
        password: "StrongPassword123",
      }),
    });

    const data = await res.json();
    assert.equal(res.status, 201);
    assert.equal(data.status, "ok");
    assert.equal(data.user.name, "Alex Johnson");
    assert.equal(data.user.email, "alex@university.edu");
    assert.equal(data.user.passwordHash, undefined);
    assert.equal(data.user.password, undefined);

    assert.equal(testUsers.length, 1);
    assert.notEqual(testUsers[0].passwordHash, "StrongPassword123");
    assert.ok(testUsers[0].passwordHash.startsWith("$2"));
  });

  it("2. rejects duplicate email registration with 409", async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Another Student",
        email: "alex@university.edu",
        password: "AnotherPassword123",
      }),
    });

    const data = await res.json();
    assert.equal(res.status, 409);
    assert.equal(data.status, "error");
    assert.match(data.message, /already exists/i);
  });

  it("3. logs in with valid credentials and returns JWT plus safe user profile", async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "ALEX@university.edu",
        password: "StrongPassword123",
      }),
    });

    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.status, "ok");
    assert.ok(typeof data.token === "string" && data.token.split(".").length === 3);
    assert.equal(data.user.email, "alex@university.edu");
    assert.equal(data.user.passwordHash, undefined);

    savedToken = data.token;
  });

  it("4. rejects incorrect password with 401 and no token", async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "alex@university.edu",
        password: "WrongPassword999",
      }),
    });

    const data = await res.json();
    assert.equal(res.status, 401);
    assert.equal(data.token, undefined);
    assert.equal(data.message, "Invalid email or password.");
  });

  it("5. rejects accessing protected route /api/auth/me without a token", async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`);
    const data = await res.json();

    assert.equal(res.status, 401);
    assert.equal(data.status, "error");
  });

  it("6. allows accessing /api/auth/me with a valid token and ignores client userId", async () => {
    const res = await fetch(`${baseUrl}/api/auth/me?userId=999`, {
      headers: {
        Authorization: `Bearer ${savedToken}`,
      },
    });
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.status, "ok");
    assert.equal(data.user.id, 1);
    assert.equal(data.user.email, "alex@university.edu");
    assert.equal(data.user.passwordHash, undefined);
  });

  it("7. allows registering as an organiser (role=ORGANISER -> ADMIN) and rejects invalid roles", async () => {
    const orgRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Event Organiser",
        email: "organiser@university.edu",
        password: "StrongPassword123",
        role: "ORGANISER",
      }),
    });
    const orgData = await orgRes.json();

    assert.equal(orgRes.status, 201);
    assert.equal(orgData.user.role, "ADMIN");

    const badRoleRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Bad Role User",
        email: "badrole@university.edu",
        password: "StrongPassword123",
        role: "SUPERADMIN",
      }),
    });
    assert.equal(badRoleRes.status, 400);
  });
});
