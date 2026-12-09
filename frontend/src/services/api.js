export function normalizeApiBaseUrl(rawUrl) {
  return String(rawUrl || "").trim().replace(/\/+$/, "");
}

const API_BASE_URL = normalizeApiBaseUrl(import.meta.env?.VITE_API_BASE_URL);

export function buildApiUrl(path, baseUrl = API_BASE_URL) {
  const normalizedBase = normalizeApiBaseUrl(baseUrl);
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

/**
 * Helper for sending JSON requests and extracting readable error messages.
 */
async function requestJson(path, options = {}) {
  let response;

  try {
    response = await fetch(buildApiUrl(path), {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
  } catch (networkError) {
    throw new Error(
      "Could not reach the SeatSync backend server. Make sure the backend is running."
    );
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const message =
      (data && data.message) || `Request failed with status ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  return data;
}

/**
 * Calls the backend health-check endpoint to verify server availability.
 */
export async function fetchHealthStatus() {
  return requestJson("/api/health");
}

/**
 * Registers a new user via POST /api/auth/register.
 */
export async function registerUser({ name, email, password, role }) {
  return requestJson("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({
      name,
      email,
      password,
      ...(role ? { role } : {}),
    }),
  });
}

/**
 * Logs in an existing user via POST /api/auth/login.
 */
export async function loginUser({ email, password }) {
  return requestJson("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

/**
 * Fetches the currently authenticated user's profile via GET /api/auth/me.
 */
export async function fetchCurrentUser(token) {
  return requestJson("/api/auth/me", {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
}

/**
 * Fetches paginated events from PostgreSQL via GET /api/events.
 */
export async function fetchEvents({ page = 1, limit = 9 } = {}) {
  return requestJson(`/api/events?page=${page}&limit=${limit}`);
}

/**
 * Fetches a single event by ID via GET /api/events/:id.
 */
export async function fetchEventById(id) {
  return requestJson(`/api/events/${id}`);
}

/**
 * Fetches authoritative seat availability via GET /api/events/:id/availability.
 */
export async function fetchEventAvailability(id) {
  return requestJson(`/api/events/${id}/availability`);
}

/**
 * Creates a new event (Admin only) via POST /api/events.
 */
export async function createEvent(token, eventData) {
  return requestJson("/api/events", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(eventData),
  });
}

/**
 * Creates a temporary 10-minute seat hold via POST /api/events/:id/holds.
 */
export async function createSeatHold(token, eventId, quantity) {
  return requestJson(`/api/events/${eventId}/holds`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ quantity }),
  });
}

/**
 * Lists holds owned by the logged-in user via GET /api/holds.
 */
export async function fetchMyHolds(token) {
  return requestJson("/api/holds", {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
}

/**
 * Fetches a single hold owned by the logged-in user via GET /api/holds/:holdId.
 */
export async function fetchSeatHold(token, holdId) {
  return requestJson(`/api/holds/${holdId}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
}

/**
 * Cancels an ACTIVE hold owned by the logged-in user via POST /api/holds/:holdId/cancel.
 */
export async function cancelSeatHold(token, holdId) {
  return requestJson(`/api/holds/${holdId}/cancel`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
}

/**
 * Confirms an ACTIVE hold into a Booking via POST /api/holds/:holdId/confirm
 * using a stable Idempotency-Key header.
 */
export async function confirmSeatHold(token, holdId, idempotencyKey) {
  return requestJson(`/api/holds/${holdId}/confirm`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Idempotency-Key": idempotencyKey,
    },
  });
}

/**
 * Fetches paginated & filtered bookings for the logged-in user via
 * GET /api/bookings/my-bookings.
 */
export async function fetchMyBookings(
  token,
  { status = "ALL", timeframe = "ALL", page = 1, limit = 10 } = {}
) {
  const params = new URLSearchParams({
    status,
    timeframe,
    page: String(page),
    limit: String(limit),
  });

  return requestJson(`/api/bookings/my-bookings?${params.toString()}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
}

/**
 * Cancels a CONFIRMED booking owned by the logged-in user via
 * POST /api/bookings/:bookingId/cancel.
 */
export async function cancelBooking(token, bookingId) {
  return requestJson(`/api/bookings/${bookingId}/cancel`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
}
