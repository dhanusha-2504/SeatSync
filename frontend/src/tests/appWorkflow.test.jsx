import { createRequire } from "module";
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import App from "../App";
import { buildApiUrl, normalizeApiBaseUrl } from "../services/api";

const require = createRequire(import.meta.url);

process.env.JWT_SECRET =
  process.env.JWT_SECRET || "frontend-e2e-test-jwt-secret-key";
process.env.JWT_EXPIRES_IN = "1h";

const { prisma } = require("../../../backend/src/config/database");
const backendApp = require("../../../backend/src/app");

describe("SeatSync Full Frontend-Backend Integration Workflow", () => {
  let server;
  let baseUrl;
  let simulateBackendDown = false;
  const nativeFetch = globalThis.fetch;

  const users = [];
  const events = [
    {
      id: 1,
      title: "Campus Tech Summit",
      description: "Full-day student tech talks and networking.",
      location: "Main Auditorium",
      eventDate: new Date("2027-06-15T10:00:00.000Z"),
      ticketPrice: "15.00",
      capacity: 10,
      remainingSeats: 10,
      createdAt: new Date(),
    },
    {
      id: 2,
      title: "Sold Out Robotics Expo",
      description: "Student robot showcase at the engineering atrium.",
      location: "Engineering Atrium",
      eventDate: new Date("2027-06-20T14:00:00.000Z"),
      ticketPrice: "0.00",
      capacity: 5,
      remainingSeats: 0,
      createdAt: new Date(),
    },
  ];
  const seatHolds = [];
  const bookings = [];
  let nextUserId = 1;
  let nextEventId = 3;
  let nextHoldId = 1;
  let nextBookingId = 1;

  const originals = {
    userFindUnique: prisma.user.findUnique,
    userCreate: prisma.user.create,
    eventFindMany: prisma.event.findMany,
    eventCount: prisma.event.count,
    eventFindUnique: prisma.event.findUnique,
    eventCreate: prisma.event.create,
    seatHoldFindUnique: prisma.seatHold.findUnique,
    seatHoldFindMany: prisma.seatHold.findMany,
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

  beforeAll(async () => {
    prisma.user.findUnique = async ({ where, select }) => {
      const found = users.find((u) =>
        where.id !== undefined ? u.id === where.id : u.email === where.email
      );
      if (!found) return null;
      if (!select) return { ...found };
      const p = {};
      for (const k of Object.keys(select)) {
        if (select[k]) p[k] = found[k];
      }
      return p;
    };

    prisma.user.create = async ({ data, select }) => {
      const created = {
        id: nextUserId++,
        ...data,
        createdAt: new Date(),
      };
      users.push(created);
      if (!select) return { ...created };
      const p = {};
      for (const k of Object.keys(select)) {
        if (select[k]) p[k] = created[k];
      }
      return p;
    };

    prisma.event.findMany = async ({ skip = 0, take = 9 } = {}) =>
      events.slice(skip, skip + take).map((e) => ({ ...e }));

    prisma.event.count = async () => events.length;

    prisma.event.findUnique = async ({ where, select }) => {
      const found = events.find((e) => e.id === where.id);
      if (!found) return null;
      if (!select) return { ...found };
      const p = {};
      for (const k of Object.keys(select)) {
        if (select[k]) p[k] = found[k];
      }
      return p;
    };

    prisma.event.create = async ({ data }) => {
      const created = {
        id: nextEventId++,
        ...data,
        createdAt: new Date(),
      };
      events.push(created);
      return { ...created };
    };

    prisma.seatHold.findUnique = async ({ where, include }) => {
      const found = seatHolds.find((h) => h.id === where.id);
      if (!found) return null;
      return include?.event ? attachEvent(found) : { ...found };
    };

    prisma.seatHold.findMany = async ({ where }) =>
      seatHolds
        .filter((h) => h.userId === where.userId)
        .map((h) => attachEvent(h));

    prisma.seatHold.create = async ({ data }) => {
      const created = { id: nextHoldId++, ...data, createdAt: new Date() };
      seatHolds.push(created);
      return { ...created };
    };

    function filterBookings(where) {
      return bookings.filter((b) => {
        if (where.userId !== undefined && b.userId !== where.userId) return false;
        if (where.status !== undefined && b.status !== where.status) return false;
        return true;
      });
    }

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

    prisma.booking.findMany = async ({ where, include, skip = 0, take = 10 }) =>
      filterBookings(where)
        .sort((a, b) => b.createdAt - a.createdAt || b.id - a.id)
        .slice(skip, skip + take)
        .map((b) => (include?.event ? attachEvent(b) : { ...b }));

    prisma.booking.count = async ({ where }) => filterBookings(where).length;

    prisma.booking.create = async ({ data, include }) => {
      const created = { id: nextBookingId++, ...data, createdAt: new Date() };
      bookings.push(created);
      return include?.event ? attachEvent(created) : { ...created };
    };

    prisma.$queryRaw = async (strings, ...values) => runRawQuery(strings, ...values);
    prisma.$executeRaw = async (strings, ...values) =>
      runRawExecute(strings, ...values);
    prisma.$transaction = async (fn) => fn(makeTxClient());

    await new Promise((resolve) => {
      server = backendApp.listen(0, "127.0.0.1", () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    // Forward relative /api calls from React services/api.js to the live test Express server
    globalThis.fetch = async (input, init) => {
      const rawUrl = typeof input === "string" ? input : input.url;
      if (rawUrl.startsWith("/api")) {
        if (simulateBackendDown) {
          throw new TypeError("Failed to fetch");
        }
        return nativeFetch(`${baseUrl}${rawUrl}`, init);
      }
      return nativeFetch(input, init);
    };
  });

  afterAll(async () => {
    globalThis.fetch = nativeFetch;
    prisma.user.findUnique = originals.userFindUnique;
    prisma.user.create = originals.userCreate;
    prisma.event.findMany = originals.eventFindMany;
    prisma.event.count = originals.eventCount;
    prisma.event.findUnique = originals.eventFindUnique;
    prisma.event.create = originals.eventCreate;
    prisma.seatHold.findUnique = originals.seatHoldFindUnique;
    prisma.seatHold.findMany = originals.seatHoldFindMany;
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

  beforeEach(() => {
    simulateBackendDown = false;
    localStorage.clear();
    window.history.pushState({}, "", "/");
  });

  function clickNavLink(label) {
    const mainNav = screen.getByRole("navigation", { name: "Main navigation" });
    const links = within(mainNav).getAllByRole("link", { name: label });
    fireEvent.click(links[0]);
  }

  it("1. renders Home page, mobile menu toggle, requires login on My Bookings, and handles backend downtime gracefully", async () => {
    render(<App />);

    expect(
      screen.getByRole("heading", { name: /MAKE EVERY MOMENT\s*AN EXPERIENCE\./i })
    ).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Explore Events/i }).length).toBeGreaterThan(0);

    // Test responsive mobile menu toggle button
    const toggleBtn = screen.getByRole("button", { name: /Toggle navigation menu/i });
    expect(toggleBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute("aria-expanded", "true");

    // Protected My Bookings page requires login (accessible via footer when logged out)
    const footer = screen.getByRole("contentinfo");
    fireEvent.click(within(footer).getByRole("link", { name: "My Bookings" }));
    expect(
      await screen.findByRole("heading", { name: /Sign In Required/i })
    ).toBeInTheDocument();

    // Simulate backend downtime on Events page
    simulateBackendDown = true;
    clickNavLink("Explore Events");
    expect(
      await screen.findByText(/Could not reach the SeatSync backend server/i)
    ).toBeInTheDocument();
  });

  it("2. completes full 12-step workflow: register, login, browse, hold, confirm, view My Bookings, cancel, release seats", async () => {
    render(<App />);

    // Register a student
    clickNavLink("Register");
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Alex Student" },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "alex@university.edu" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "StrongPass123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Register" }));

    expect(
      await screen.findByText(/Account created for Alex Student/i, {}, { timeout: 4000 })
    ).toBeInTheDocument();

    // Test invalid login first
    clickNavLink("Login");
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "alex@university.edu" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "WrongPass" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Login" }));
    expect(
      await screen.findByText(/Invalid email or password/i, {}, { timeout: 4000 })
    ).toBeInTheDocument();

    // Step 1: Valid login
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "StrongPass123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Login" }));
    expect(
      await screen.findByText(/Welcome back, Alex Student/i, {}, { timeout: 4000 })
    ).toBeInTheDocument();
    const mainNavAfterLogin = screen.getByRole("navigation", {
      name: "Main navigation",
    });
    expect(
      within(mainNavAfterLogin).getByRole("button", { name: "Logout" })
    ).toBeInTheDocument();

    // Step 2: Browse events from backend
    clickNavLink("Explore Events");
    expect(await screen.findByText("Campus Tech Summit")).toBeInTheDocument();
    expect(screen.getByText("Sold Out Robotics Expo")).toBeInTheDocument();
    expect(screen.getByText("10 / 10 seats left")).toBeInTheDocument();
    expect(screen.getByText("0 / 5 seats left")).toBeInTheDocument();

    // Step 3: Open Campus Tech Summit details
    const detailLinks = screen.getAllByRole("link", { name: "View Details" });
    fireEvent.click(detailLinks[0]);
    expect(
      await screen.findByRole("heading", { name: "Campus Tech Summit" })
    ).toBeInTheDocument();
    expect(screen.getByText("10 / 10")).toBeInTheDocument();

    // Step 4: Reject invalid 0 quantity, then select 3 seats
    const qtyInput = screen.getByLabelText("Number of Seats");
    fireEvent.change(qtyInput, { target: { value: "0" } });
    expect(
      screen.getByText(/Seat quantity must be a positive whole number/i)
    ).toBeInTheDocument();

    fireEvent.change(qtyInput, { target: { value: "3" } });

    // Step 5 & 6: Create temporary hold & see countdown timer
    fireEvent.click(screen.getByRole("button", { name: "Reserve Seats" }));
    expect(await screen.findByText("Hold #1")).toBeInTheDocument();
    expect(screen.getByText("ACTIVE")).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent(/Expires in/i);
    expect(await screen.findByText("7 seats")).toBeInTheDocument();

    // Step 7 & 8: Confirm booking & see confirmation
    fireEvent.click(screen.getByRole("button", { name: "Confirm Booking" }));
    expect(await screen.findByText("Booking #1")).toBeInTheDocument();
    expect(screen.getByText("Booking Confirmed")).toBeInTheDocument();
    expect(await screen.findByText("7 seats")).toBeInTheDocument();

    // Step 9: Open My Bookings
    fireEvent.click(screen.getByRole("link", { name: "View My Bookings" }));
    expect(await screen.findByText("Campus Tech Summit")).toBeInTheDocument();
    expect(screen.getByText("CONFIRMED")).toBeInTheDocument();

    // Step 10, 11 & 12: Cancel booking, verify status & released seats
    fireEvent.click(screen.getByRole("button", { name: "Cancel Booking" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, Cancel Booking" }));

    expect(
      await screen.findByText(/Booking #1 cancelled\. 3 seat\(s\) returned/i)
    ).toBeInTheDocument();
    expect(screen.getByText("CANCELLED")).toBeInTheDocument();
    expect(screen.getByText("10 / 10")).toBeInTheDocument();

    // Verify sold-out event page
    clickNavLink("Explore Events");
    const updatedLinks = await screen.findAllByRole("link", { name: "View Details" });
    fireEvent.click(updatedLinks[1]);
    expect(
      await screen.findByText(/This event is sold out/i)
    ).toBeInTheDocument();

    // Verify logout clears session
    fireEvent.click(screen.getByRole("button", { name: "Logout" }));
    await waitFor(() => {
      const mainNav = screen.getByRole("navigation", { name: "Main navigation" });
      expect(within(mainNav).getByRole("link", { name: "Login" })).toBeInTheDocument();
    });
  });

  it("3. displays expired hold status, releases seats, and blocks confirming expired holds", async () => {
    render(<App />);

    // Log in with existing student
    clickNavLink("Login");
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "alex@university.edu" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "StrongPass123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Login" }));
    await screen.findByText(/Welcome back, Alex Student/i, {}, { timeout: 4000 });

    clickNavLink("Explore Events");
    const detailLinks = await screen.findAllByRole("link", { name: "View Details" });
    fireEvent.click(detailLinks[0]);
    await screen.findByRole("heading", { name: "Campus Tech Summit" });

    // Create a 2-seat hold (10 -> 8)
    fireEvent.change(screen.getByLabelText("Number of Seats"), {
      target: { value: "2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Reserve Seats" }));
    const holdLabel = await screen.findByText(/^Hold #\d+$/);
    expect(holdLabel).toBeInTheDocument();
    expect(await screen.findByText("8 seats")).toBeInTheDocument();

    // Simulate backend hold expiration before user clicks Confirm Booking
    const createdHoldId = Number(holdLabel.textContent.replace("Hold #", ""));
    seatHolds.find((h) => h.id === createdHoldId).expiresAt = new Date(
      Date.now() - 5000
    );

    fireEvent.click(screen.getByRole("button", { name: "Confirm Booking" }));

    expect(
      await screen.findByText(/Your seat hold has expired and the seats have been released/i)
    ).toBeInTheDocument();
    expect(screen.getByText("EXPIRED")).toBeInTheDocument();
    expect(await screen.findByText("10 / 10")).toBeInTheDocument();
  });

  it("4. normalizes trailing slashes on VITE_API_BASE_URL", () => {
    expect(normalizeApiBaseUrl("https://api.seatsync.app///")).toBe(
      "https://api.seatsync.app"
    );
    expect(buildApiUrl("/api/events", "https://api.seatsync.app/")).toBe(
      "https://api.seatsync.app/api/events"
    );
    expect(buildApiUrl("api/health", "https://api.seatsync.app/")).toBe(
      "https://api.seatsync.app/api/health"
    );
    expect(buildApiUrl("/api/events", "")).toBe("/api/events");
  });

  it("5. clears stale hold state on logout/event switch and re-scrolls on repeated navbar hash clicks", async () => {
    const scrollSpy = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollSpy;

    try {
      render(<App />);

      // Repeated Categories / About clicks on HomePage should scroll every time
      clickNavLink("Categories");
      await waitFor(() => expect(scrollSpy).toHaveBeenCalledTimes(1));
      clickNavLink("Categories");
      await waitFor(() => expect(scrollSpy).toHaveBeenCalledTimes(2));
      clickNavLink("About");
      await waitFor(() => expect(scrollSpy).toHaveBeenCalledTimes(3));

      // Log in, hold seats on Event 1, then verify Logout clears stale hold card immediately
      clickNavLink("Login");
      fireEvent.change(screen.getByLabelText("Email"), {
        target: { value: "alex@university.edu" },
      });
      fireEvent.change(screen.getByLabelText("Password"), {
        target: { value: "StrongPass123" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Login" }));
      await screen.findByText(/Welcome back, Alex Student/i, {}, { timeout: 4000 });

      clickNavLink("Explore Events");
      const detailLinks = await screen.findAllByRole("link", { name: "View Details" });
      fireEvent.click(detailLinks[0]);
      await screen.findByRole("heading", { name: "Campus Tech Summit" });

      fireEvent.click(screen.getByRole("button", { name: "Reserve Seats" }));
      expect(await screen.findByText(/^Hold #\d+$/)).toBeInTheDocument();

      // Switch to Event 2 via Back to Events -> View Details and ensure Event 1 hold does not leak
      fireEvent.click(screen.getByRole("link", { name: /Back to Events/i }));
      const eventLinksAfter = await screen.findAllByRole("link", { name: "View Details" });
      fireEvent.click(eventLinksAfter[1]);
      await screen.findByRole("heading", { name: "Sold Out Robotics Expo" });
      expect(screen.queryByText(/^Hold #\d+$/)).not.toBeInTheDocument();

      // Return to Event 1 (hydrates ACTIVE hold), then Logout directly on the page
      fireEvent.click(screen.getByRole("link", { name: /Back to Events/i }));
      const eventLinksReturn = await screen.findAllByRole("link", { name: "View Details" });
      fireEvent.click(eventLinksReturn[0]);
      expect(await screen.findByText(/^Hold #\d+$/)).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Logout" }));
      await waitFor(() => {
        expect(screen.queryByText(/^Hold #\d+$/)).not.toBeInTheDocument();
      });
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it("6. allows organiser signup to create an event and shows/cancels holds on My Bookings", async () => {
    render(<App />);

    // Register as an Organiser
    clickNavLink("Register");
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Morgan Organiser" },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "organiser@university.edu" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "StrongPass123" },
    });
    fireEvent.change(screen.getByLabelText("Account Type"), {
      target: { value: "ADMIN" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Register" }));
    expect(
      await screen.findByText(/Account created for Morgan Organiser/i, {}, { timeout: 4000 })
    ).toBeInTheDocument();

    // Log in as the Organiser
    clickNavLink("Login");
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "organiser@university.edu" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "StrongPass123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Login" }));
    await screen.findByText(/Welcome back, Morgan Organiser/i, {}, { timeout: 4000 });

    // Create an event from EventsPage UI
    clickNavLink("Explore Events");
    fireEvent.click(await screen.findByRole("button", { name: "+ Create Event" }));
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Organiser Live Summit" },
    });
    fireEvent.change(screen.getByLabelText("Location"), {
      target: { value: "Hall C" },
    });
    fireEvent.change(screen.getByLabelText(/Event Date/i), {
      target: { value: "2028-08-15T14:00" },
    });
    fireEvent.change(screen.getByLabelText(/Ticket Price/i), {
      target: { value: "10" },
    });
    fireEvent.change(screen.getByLabelText("Total Seat Capacity"), {
      target: { value: "40" },
    });
    fireEvent.change(screen.getByLabelText("Description"), {
      target: { value: "Live summit hosted by campus organiser." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Publish Event" }));

    expect(await screen.findByText("Organiser Live Summit")).toBeInTheDocument();
    expect(screen.getByText("40 / 40 seats left")).toBeInTheDocument();

    // Log out organiser and log in as student to hold seats
    fireEvent.click(screen.getByRole("button", { name: "Logout" }));
    clickNavLink("Login");
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "alex@university.edu" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "StrongPass123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Login" }));
    await screen.findByText(/Welcome back, Alex Student/i, {}, { timeout: 4000 });

    clickNavLink("Explore Events");
    expect(await screen.findByText("Organiser Live Summit")).toBeInTheDocument();
    const detailLinks = await screen.findAllByRole("link", { name: "View Details" });
    fireEvent.click(detailLinks[detailLinks.length - 1]);
    await screen.findByRole("heading", { name: "Organiser Live Summit" });

    fireEvent.change(screen.getByLabelText("Number of Seats"), {
      target: { value: "2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Reserve Seats" }));
    expect(await screen.findByText("38 seats")).toBeInTheDocument();

    // Visit My Bookings and verify the active hold is listed and can be cancelled
    clickNavLink("My Bookings");
    const holdsSection = await screen.findByRole("region", { name: "User seat holds" });
    const orgHeading = await within(holdsSection).findByText("Organiser Live Summit");
    const holdCard = orgHeading.closest("article");
    expect(within(holdCard).getByText("ACTIVE")).toBeInTheDocument();
    expect(within(holdCard).getByRole("timer")).toHaveTextContent(/Expires in/i);

    fireEvent.click(within(holdCard).getByRole("button", { name: "Cancel Hold" }));
    expect(
      await screen.findByText(/Hold #\d+ cancelled\. 2 seat\(s\) returned to "Organiser Live Summit" \(40 seat\(s\) now available\)\./i)
    ).toBeInTheDocument();
    expect(within(holdCard).getByText("CANCELLED")).toBeInTheDocument();
  }, 15000);
});
