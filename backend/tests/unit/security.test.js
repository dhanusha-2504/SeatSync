const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET =
  process.env.JWT_SECRET || "test-only-jwt-secret-key-for-seatsync";

const app = require("../../src/app");
const errorHandler = require("../../src/middleware/errorHandler");
const { createAuthRateLimiter } = require("../../src/middleware/rateLimiter");
const eventService = require("../../src/services/event.service");
const authService = require("../../src/services/auth.service");

describe("SeatSync Phase 12 Security & Error Handling Unit Tests", () => {
  let server;
  let baseUrl;

  before(async () => {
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
  });

  it("1. sets security HTTP headers via Helmet and omits X-Powered-By", async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-powered-by"), null);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.ok(res.headers.get("x-frame-options"));
  });

  it("2. handles malformed JSON cleanly with 400 instead of 500", async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{ invalid-json",
    });
    const data = await res.json();

    assert.equal(res.status, 400);
    assert.equal(data.status, "error");
    assert.equal(data.message, "Invalid JSON request body.");
    assert.equal(data.stack, undefined);
  });

  it("3. rejects expired JWT tokens and malformed Bearer headers with 401", async () => {
    const expiredToken = jwt.sign(
      { userId: 1, email: "student@university.edu", role: "STUDENT" },
      process.env.JWT_SECRET,
      { expiresIn: -10, algorithm: "HS256" }
    );

    const expiredRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${expiredToken}` },
    });
    const expiredData = await expiredRes.json();
    assert.equal(expiredRes.status, 401);
    assert.match(expiredData.message, /expired/i);

    const malformedRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: "Token abc" },
    });
    assert.equal(malformedRes.status, 401);
  });

  it("4. enforces strict input validation on event IDs, boolean prices/capacities, and password bounds", async () => {
    await assert.rejects(
      () => eventService.getEventById("1abc"),
      (err) => err.statusCode === 400
    );

    await assert.rejects(
      () =>
        eventService.createEvent({
          title: "Valid Title",
          description: "Valid description here",
          location: "Main Hall",
          eventDate: "2028-01-01T10:00:00.000Z",
          ticketPrice: false,
          capacity: 10,
        }),
      (err) => err.statusCode === 400
    );

    await assert.rejects(
      () =>
        eventService.createEvent({
          title: "Valid Title",
          description: "Valid description here",
          location: "Main Hall",
          eventDate: "2028-01-01T10:00:00.000Z",
          ticketPrice: 10,
          capacity: true,
        }),
      (err) => err.statusCode === 400
    );

    await assert.rejects(
      () =>
        authService.registerUser({
          name: "Student",
          email: "student@university.edu",
          password: "a".repeat(129),
        }),
      (err) => err.statusCode === 400
    );
  });

  it("5. masks internal 500 error messages and stack traces when NODE_ENV=production", async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";

    const testApp = express();
    testApp.get("/boom", () => {
      throw new Error("Sensitive internal SQL detail");
    });
    testApp.use(errorHandler);

    const localServer = await new Promise((resolve) => {
      const s = testApp.listen(0, "127.0.0.1", () => resolve(s));
    });

    try {
      const { port } = localServer.address();
      const res = await fetch(`http://127.0.0.1:${port}/boom`);
      const data = await res.json();

      assert.equal(res.status, 500);
      assert.equal(data.message, "Internal server error.");
      assert.equal(data.stack, undefined);
    } finally {
      process.env.NODE_ENV = prevEnv;
      await new Promise((resolve) => localServer.close(resolve));
    }
  });

  it("6. rate limits repeated authentication requests with 429", async () => {
    const limitedApp = express();
    const limiter = createAuthRateLimiter({ windowMs: 60000, limit: 2 });
    limitedApp.post("/auth/login", limiter, (req, res) =>
      res.status(200).json({ ok: true })
    );

    const localServer = await new Promise((resolve) => {
      const s = limitedApp.listen(0, "127.0.0.1", () => resolve(s));
    });

    try {
      const { port } = localServer.address();
      const url = `http://127.0.0.1:${port}/auth/login`;

      const r1 = await fetch(url, { method: "POST" });
      const r2 = await fetch(url, { method: "POST" });
      const r3 = await fetch(url, { method: "POST" });

      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.equal(r3.status, 429);
      const data3 = await r3.json();
      assert.match(data3.message, /too many authentication attempts/i);
    } finally {
      await new Promise((resolve) => localServer.close(resolve));
    }
  });

  it("7. configures trust proxy for X-Forwarded-For and normalizes trailing slash in CLIENT_URL for CORS", async () => {
    assert.equal(app.get("trust proxy"), 1);

    const prevClientUrl = process.env.CLIENT_URL;
    process.env.CLIENT_URL = "https://seatsync.example.com/";

    const originalConsoleError = console.error;
    const errorsLogged = [];
    console.error = (...args) => {
      errorsLogged.push(args.map(String).join(" "));
    };

    try {
      const allowedRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: "https://seatsync.example.com" },
      });
      assert.equal(allowedRes.status, 200);
      assert.equal(
        allowedRes.headers.get("access-control-allow-origin"),
        "https://seatsync.example.com"
      );

      const blockedRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: "https://evil.example.com" },
      });
      assert.equal(blockedRes.status, 200);
      assert.equal(blockedRes.headers.get("access-control-allow-origin"), null);

      // Verify X-Forwarded-For against /api/auth/login does not emit ERR_ERL_UNEXPECTED_X_FORWARDED_FOR
      const xffRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": "203.0.113.42",
        },
        body: "{}",
      });
      assert.equal(xffRes.status, 400);
      assert.equal(
        errorsLogged.some((msg) =>
          msg.includes("ERR_ERL_UNEXPECTED_X_FORWARDED_FOR")
        ),
        false
      );
    } finally {
      console.error = originalConsoleError;
      if (prevClientUrl === undefined) {
        delete process.env.CLIENT_URL;
      } else {
        process.env.CLIENT_URL = prevClientUrl;
      }
    }
  });

  it("8. allows deployed Vercel origins, Vercel preview URLs, localhost, and OPTIONS preflight headers", async () => {
    const originsToAllow = [
      "https://seat-sync-3y53.vercel.app",
      "https://seat-sync-3y53-git-main.vercel.app",
      "http://localhost:5173",
      "http://127.0.0.1:5173",
    ];

    for (const origin of originsToAllow) {
      const preflight = await fetch(`${baseUrl}/api/auth/login`, {
        method: "OPTIONS",
        headers: {
          Origin: origin,
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers":
            "Content-Type, Authorization, Idempotency-Key",
        },
      });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
      assert.equal(
        preflight.headers.get("access-control-allow-credentials"),
        "true"
      );
    }
  });
});
