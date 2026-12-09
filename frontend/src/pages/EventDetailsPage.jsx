import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
  cancelSeatHold,
  confirmSeatHold,
  createSeatHold,
  fetchEventAvailability,
  fetchEventById,
  fetchMyHolds,
  fetchSeatHold,
} from "../services/api";
import {
  formatEventDate,
  formatTicketPrice,
  getEventBannerImage,
  getEventCategory,
} from "../utils/formatEvent";

function getStatusLabel(availabilityStatus) {
  if (availabilityStatus === "SOLD_OUT") return "Sold Out";
  if (availabilityStatus === "LIMITED") return "Limited Seats";
  return "Available";
}

function formatCountdown(millisecondsRemaining) {
  const totalSeconds = Math.max(0, Math.ceil(millisecondsRemaining / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(
    2,
    "0"
  )}`;
}

function formatExpirationTime(dateValue) {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
}

function generateIdempotencyKey() {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `seatsync-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

const BOOKING_STEPS = [
  { num: 1, label: "Select" },
  { num: 2, label: "Hold" },
  { num: 3, label: "Review" },
  { num: 4, label: "Confirm" },
  { num: 5, label: "Booked" },
];

function EventDetailsPage() {
  const { id } = useParams();
  const { token, isAuthenticated } = useAuth();

  const [event, setEvent] = useState(null);
  const [availability, setAvailability] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshingAvailability, setRefreshingAvailability] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const [seatQuantityInput, setSeatQuantityInput] = useState("1");
  const [quantityError, setQuantityError] = useState("");
  const [holdError, setHoldError] = useState("");
  const [submittingHold, setSubmittingHold] = useState(false);
  const [cancellingHold, setCancellingHold] = useState(false);

  const [activeHold, setActiveHold] = useState(null);
  const [remainingMs, setRemainingMs] = useState(0);

  // One stable Idempotency-Key generated per hold confirmation attempt and reused on retries
  const [confirmIdempotencyKey, setConfirmIdempotencyKey] = useState("");
  const [confirmingBooking, setConfirmingBooking] = useState(false);
  const [confirmError, setConfirmError] = useState("");
  const [confirmedBooking, setConfirmedBooking] = useState(null);

  const refreshAvailability = useCallback(async () => {
    setRefreshingAvailability(true);
    try {
      const availData = await fetchEventAvailability(id);
      setAvailability(availData.availability);
      return availData.availability;
    } catch (error) {
      setHoldError(
        error.message || "Unable to refresh live seat availability."
      );
      return null;
    } finally {
      setRefreshingAvailability(false);
    }
  }, [id]);

  const loadEventAndAvailability = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    setHoldError("");
    setConfirmError("");
    setQuantityError("");
    setActiveHold(null);
    setRemainingMs(0);
    setConfirmIdempotencyKey("");
    setConfirmedBooking(null);
    try {
      const [eventData, availData] = await Promise.all([
        fetchEventById(id),
        fetchEventAvailability(id),
      ]);
      setEvent(eventData.event);
      setAvailability(availData.availability);
      setSeatQuantityInput("1");

      // Hydrate any existing ACTIVE hold for this event from PostgreSQL
      if (isAuthenticated && token) {
        try {
          const holdsData = await fetchMyHolds(token);
          const matchingActive = (holdsData.holds || []).find(
            (h) => Number(h.eventId) === Number(id) && h.status === "ACTIVE"
          );
          if (matchingActive) {
            setActiveHold(matchingActive);
            setRemainingMs(
              Math.max(
                0,
                new Date(matchingActive.expiresAt).getTime() - Date.now()
              )
            );
            setConfirmIdempotencyKey((prev) => prev || generateIdempotencyKey());
          }
        } catch {
          // Non-fatal: hold hydration error should not block viewing event details
        }
      }
    } catch (error) {
      setEvent(null);
      setAvailability(null);
      setActiveHold(null);
      setRemainingMs(0);
      setConfirmIdempotencyKey("");
      setConfirmedBooking(null);
      setErrorMessage(error.message || "Unable to load event details.");
    } finally {
      setLoading(false);
    }
  }, [id, isAuthenticated, token]);

  useEffect(() => {
    loadEventAndAvailability();
  }, [loadEventAndAvailability]);

  // Display-only countdown derived from server-provided hold.expiresAt;
  // when it reaches 0, ask the authoritative backend to confirm expiration & refresh seats.
  useEffect(() => {
    if (!activeHold || activeHold.status !== "ACTIVE") {
      setRemainingMs(0);
      return;
    }

    let isCancelled = false;
    let expirationSynced = false;

    async function syncExpirationWithBackend() {
      if (expirationSynced || isCancelled || !token) return;
      expirationSynced = true;

      try {
        const data = await fetchSeatHold(token, activeHold.id);
        if (!isCancelled && data.hold) {
          setActiveHold(data.hold);
        }
      } catch {
        // Ignore transient sync error; availability refresh still runs below
      } finally {
        if (!isCancelled) {
          await refreshAvailability();
        }
      }
    }

    function updateTick() {
      const expiresAtMs = new Date(activeHold.expiresAt).getTime();
      const diff = expiresAtMs - Date.now();

      if (diff <= 0) {
        setRemainingMs(0);
        syncExpirationWithBackend();
        return false;
      }

      setRemainingMs(diff);
      return true;
    }

    const stillActive = updateTick();
    if (!stillActive) return;

    const intervalId = setInterval(() => {
      const active = updateTick();
      if (!active) {
        clearInterval(intervalId);
      }
    }, 1000);

    return () => {
      isCancelled = true;
      clearInterval(intervalId);
    };
  }, [activeHold, token, refreshAvailability]);

  if (loading) {
    return (
      <div className="container page-section">
        <div className="skeleton-grid" role="status" aria-label="Loading event details...">
          <div className="skeleton-card" style={{ gridColumn: "1 / -1" }}>
            <div className="skeleton-media" style={{ maxHeight: "340px" }} />
            <div className="skeleton-body">
              <div className="skeleton-line skeleton-line--title" />
              <div className="skeleton-line" />
              <div className="skeleton-line skeleton-line--short" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (errorMessage || !event) {
    return (
      <div className="container page-section">
        <div className="empty-state-card">
          <h1>Event Not Available</h1>
          <p>{errorMessage || "The requested event could not be found."}</p>
          <div className="hero-actions" style={{ justifyContent: "center" }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={loadEventAndAvailability}
            >
              Try Again
            </button>
            <Link to="/events" className="btn btn-primary">
              Back to Events
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const totalCapacity = availability?.totalCapacity ?? event.capacity;
  const availableSeats = availability?.remainingSeats ?? event.remainingSeats;
  const availabilityStatus =
    availability?.availabilityStatus ??
    (availableSeats <= 0 ? "SOLD_OUT" : "AVAILABLE");
  const isSoldOut = availableSeats <= 0 || availabilityStatus === "SOLD_OUT";

  const parsedQuantity = Number(seatQuantityInput);
  const isValidQuantity =
    seatQuantityInput.trim() !== "" &&
    Number.isInteger(parsedQuantity) &&
    parsedQuantity >= 1 &&
    parsedQuantity <= availableSeats;

  const formattedPrice = formatTicketPrice(event.ticketPrice);
  const formattedDate = formatEventDate(event.eventDate);
  const bannerImage = getEventBannerImage(event);
  const category = getEventCategory(event);
  const totalCost = !isValidQuantity
    ? "—"
    : Number(event.ticketPrice) <= 0
    ? "Free"
    : `$${(Number(event.ticketPrice) * parsedQuantity).toFixed(2)}`;

  // Derive visual step indicator (1..5) from live booking workflow state
  let currentStep = 1;
  if (submittingHold) currentStep = 2;
  if (activeHold?.status === "ACTIVE") currentStep = 3;
  if (confirmingBooking) currentStep = 4;
  if (confirmedBooking) currentStep = 5;

  function validateInput(rawValue, currentAvailableSeats) {
    if (rawValue.trim() === "") {
      return "Please enter a seat quantity.";
    }
    const num = Number(rawValue);
    if (!Number.isInteger(num) || num <= 0) {
      return "Seat quantity must be a positive whole number (1 or more).";
    }
    if (num > currentAvailableSeats) {
      return `Only ${currentAvailableSeats} seat(s) are currently available.`;
    }
    return "";
  }

  function handleDecrease() {
    setHoldError("");
    const next = Math.max(
      1,
      (Number.isInteger(parsedQuantity) ? parsedQuantity : 1) - 1
    );
    const nextStr = String(next);
    setSeatQuantityInput(nextStr);
    setQuantityError(validateInput(nextStr, availableSeats));
  }

  function handleIncrease() {
    setHoldError("");
    const current = Number.isInteger(parsedQuantity) ? parsedQuantity : 0;
    const next = Math.min(Math.max(1, availableSeats), current + 1);
    const nextStr = String(next);
    setSeatQuantityInput(nextStr);
    setQuantityError(validateInput(nextStr, availableSeats));
  }

  function handleQuantityChange(e) {
    setHoldError("");
    const rawValue = e.target.value;
    setSeatQuantityInput(rawValue);
    setQuantityError(validateInput(rawValue, availableSeats));
  }

  async function handleReserveSeats() {
    setHoldError("");
    setConfirmError("");
    setConfirmedBooking(null);

    if (!isAuthenticated || !token) {
      setHoldError("Please log in first to hold seats for this event.");
      return;
    }

    const validationMsg = validateInput(seatQuantityInput, availableSeats);
    if (validationMsg) {
      setQuantityError(validationMsg);
      return;
    }

    setQuantityError("");
    setSubmittingHold(true);

    try {
      const data = await createSeatHold(token, id, parsedQuantity);
      setActiveHold(data.hold);
      setRemainingMs(
        Math.max(0, new Date(data.hold.expiresAt).getTime() - Date.now())
      );
      // Generate one stable Idempotency-Key for this hold's confirmation attempt
      setConfirmIdempotencyKey(generateIdempotencyKey());
      await refreshAvailability();
    } catch (error) {
      setHoldError(error.message || "Unable to reserve seats right now.");
      await refreshAvailability();
    } finally {
      setSubmittingHold(false);
    }
  }

  async function handleConfirmBooking() {
    if (
      !activeHold ||
      !token ||
      confirmingBooking ||
      confirmedBooking ||
      activeHold.status !== "ACTIVE"
    ) {
      return;
    }

    setConfirmError("");
    setConfirmingBooking(true);

    // Reuse the existing stable key for retries; never generate a new one per click
    const keyToUse = confirmIdempotencyKey;

    try {
      const data = await confirmSeatHold(token, activeHold.id, keyToUse);
      setConfirmedBooking(data.booking);
      setActiveHold((prev) =>
        prev ? { ...prev, status: "CONFIRMED" } : prev
      );
      await refreshAvailability();
    } catch (error) {
      setConfirmError(
        error.message || "Unable to confirm booking. Please try again."
      );
      // Sync hold status in case it expired on the backend
      try {
        const fresh = await fetchSeatHold(token, activeHold.id);
        if (fresh.hold) {
          setActiveHold(fresh.hold);
        }
      } catch {
        // Ignore secondary sync error
      }
      await refreshAvailability();
    } finally {
      setConfirmingBooking(false);
    }
  }

  async function handleCancelHold() {
    if (!activeHold || !token || confirmingBooking || cancellingHold) return;
    setHoldError("");
    setConfirmError("");
    setCancellingHold(true);

    try {
      const data = await cancelSeatHold(token, activeHold.id);
      setActiveHold(data.hold);
      setConfirmIdempotencyKey("");
      await refreshAvailability();
    } catch (error) {
      setHoldError(error.message || "Unable to cancel seat hold.");
      try {
        const fresh = await fetchSeatHold(token, activeHold.id);
        setActiveHold(fresh.hold);
      } catch {
        // Ignore secondary fetch error
      }
      await refreshAvailability();
    } finally {
      setCancellingHold(false);
    }
  }

  const badgeClass =
    availabilityStatus === "SOLD_OUT"
      ? "details-category status-sold-out"
      : availabilityStatus === "LIMITED"
      ? "details-category status-limited"
      : "details-category";

  return (
    <div className="container page-section">
      <Link to="/events" className="back-link">
        &larr; Back to Events
      </Link>

      <div className="details-layout">
        <div className="details-main">
          <div className="details-image-wrapper">
            <img
              src={bannerImage}
              alt={event.title}
              className="details-image"
            />
          </div>

          <div className="details-badges-row">
            <span className="event-category-pill">{category}</span>
            <span className={badgeClass}>
              {getStatusLabel(availabilityStatus)}
            </span>
          </div>

          <h1 className="details-title">{event.title}</h1>
          <p className="details-description">{event.description}</p>

          <div className="details-info-grid">
            <div className="info-tile">
              <span className="info-label">Date &amp; Time</span>
              <span className="info-value">{formattedDate}</span>
            </div>
            <div className="info-tile">
              <span className="info-label">Venue &amp; Location</span>
              <span className="info-value">{event.location}</span>
            </div>
            <div className="info-tile">
              <span className="info-label">Ticket Price</span>
              <span className="info-value">{formattedPrice}</span>
            </div>
            <div className="info-tile">
              <span className="info-label">Remaining Seats</span>
              <span className="info-value">
                {availableSeats} / {totalCapacity}
              </span>
            </div>
          </div>
        </div>

        <aside className="booking-panel">
          <div className="booking-panel-header">
            <h2>Reserve Your Seats</h2>
            <button
              type="button"
              className="btn-link-refresh"
              disabled={refreshingAvailability}
              onClick={refreshAvailability}
            >
              {refreshingAvailability ? "Refreshing..." : "Refresh Availability"}
            </button>
          </div>

          {/* 5-Step Visual Booking Progress */}
          <ol className="booking-stepper" aria-label="Booking progress">
            {BOOKING_STEPS.map((step) => {
              const isDone = currentStep > step.num || confirmedBooking;
              const isActive = currentStep === step.num && !confirmedBooking;
              const stepClass = [
                "booking-step-item",
                isDone ? "booking-step-item--done" : "",
                isActive ? "booking-step-item--active" : "",
              ]
                .filter(Boolean)
                .join(" ");
              return (
                <li key={step.num} className={stepClass}>
                  <span className="booking-step-dot">{step.num}</span>
                  <span>{step.label}</span>
                </li>
              );
            })}
          </ol>

          <div className="capacity-summary">
            <div className="capacity-row">
              <span>Total Capacity</span>
              <strong>{totalCapacity} seats</strong>
            </div>
            <div className="capacity-row">
              <span>Available Seats</span>
              <strong
                className={isSoldOut ? "seats-sold-out" : "seats-available"}
              >
                {availableSeats} seats
              </strong>
            </div>
            <div className="capacity-row">
              <span>Status</span>
              <strong>{getStatusLabel(availabilityStatus)}</strong>
            </div>
          </div>

          {confirmedBooking && (
            <section
              className="booking-confirmed-card"
              aria-label="Confirmed booking details"
            >
              <div className="hold-status-header">
                <span className="hold-id-label">
                  Booking #{confirmedBooking.id}
                </span>
                <span className="status-pill status-pill-confirmed">
                  {confirmedBooking.status}
                </span>
              </div>

              <h3 className="confirmed-title">Booking Confirmed</h3>
              <ul className="confirmed-details-list">
                <li>
                  <span>Event:</span>
                  <strong>
                    {confirmedBooking.eventName} (ID #{confirmedBooking.eventId})
                  </strong>
                </li>
                <li>
                  <span>Seats:</span>
                  <strong>{confirmedBooking.quantity}</strong>
                </li>
                <li>
                  <span>Booked at:</span>
                  <strong>{formatEventDate(confirmedBooking.createdAt)}</strong>
                </li>
              </ul>

              <Link to="/my-bookings" className="btn btn-secondary btn-full">
                View My Bookings
              </Link>
            </section>
          )}

          {activeHold && !confirmedBooking && (
            <section className="hold-status-card" aria-label="Seat hold status">
              <div className="hold-status-header">
                <span className="hold-id-label">Hold #{activeHold.id}</span>
                <span
                  className={`status-pill ${
                    activeHold.status === "ACTIVE"
                      ? "status-pill-confirmed"
                      : "status-pill-pending"
                  }`}
                >
                  {activeHold.status}
                </span>
              </div>

              <p className="hold-detail-line">
                Reserved seats: <strong>{activeHold.quantity}</strong>
              </p>

              {activeHold.expiresAt && (
                <p className="hold-detail-line">
                  Hold expires at:{" "}
                  <strong>{formatExpirationTime(activeHold.expiresAt)}</strong>
                </p>
              )}

              {activeHold.status === "ACTIVE" && (
                <>
                  <p className="hold-timer" role="timer">
                    Expires in <strong>{formatCountdown(remainingMs)}</strong>
                  </p>
                  <p className="hold-helper-text">
                    Review your reserved seats and confirm before the timer ends
                    to finalize your booking.
                  </p>
                  <div className="hold-actions-stack">
                    <button
                      type="button"
                      className="btn btn-primary btn-full"
                      disabled={confirmingBooking || cancellingHold}
                      onClick={handleConfirmBooking}
                    >
                      {confirmingBooking
                        ? "Confirming Booking..."
                        : "Confirm Booking"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-full"
                      disabled={cancellingHold || confirmingBooking}
                      onClick={handleCancelHold}
                    >
                      {cancellingHold ? "Releasing Seats..." : "Cancel Hold"}
                    </button>
                  </div>
                </>
              )}

              {activeHold.status === "EXPIRED" && (
                <p className="error-notice" role="status">
                  Your seat hold has expired and the seats have been released.
                </p>
              )}

              {activeHold.status === "CANCELLED" && (
                <p className="info-notice" role="status">
                  Your seat hold was cancelled and the seats have been released.
                </p>
              )}

              {confirmError && (
                <p className="error-notice" role="alert">
                  {confirmError}
                </p>
              )}
            </section>
          )}

          {isSoldOut ? (
            <div className="sold-out-notice" role="status">
              This event is sold out. No seats are currently available.
            </div>
          ) : (
            <>
              <div className="quantity-group">
                <label htmlFor="seat-quantity" className="form-label">
                  Number of Seats
                </label>
                <div className="quantity-selector">
                  <button
                    type="button"
                    className="qty-btn"
                    onClick={handleDecrease}
                    disabled={
                      !Number.isInteger(parsedQuantity) || parsedQuantity <= 1
                    }
                    aria-label="Decrease seat quantity"
                  >
                    -
                  </button>
                  <input
                    id="seat-quantity"
                    type="number"
                    min="1"
                    max={availableSeats}
                    step="1"
                    value={seatQuantityInput}
                    onChange={handleQuantityChange}
                    className="qty-input"
                  />
                  <button
                    type="button"
                    className="qty-btn"
                    onClick={handleIncrease}
                    disabled={
                      Number.isInteger(parsedQuantity) &&
                      parsedQuantity >= availableSeats
                    }
                    aria-label="Increase seat quantity"
                  >
                    +
                  </button>
                </div>
                {quantityError && (
                  <p className="field-error" role="alert">
                    {quantityError}
                  </p>
                )}
              </div>

              <div className="total-row">
                <span>Estimated Total</span>
                <strong>{totalCost}</strong>
              </div>

              {!isAuthenticated ? (
                <div className="info-notice">
                  Please <Link to="/login">log in</Link> to temporarily reserve
                  seats.
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary btn-full btn-lg"
                  disabled={
                    !isValidQuantity ||
                    submittingHold ||
                    refreshingAvailability ||
                    activeHold?.status === "ACTIVE"
                  }
                  onClick={handleReserveSeats}
                >
                  {submittingHold
                    ? "Holding Seats..."
                    : activeHold?.status === "ACTIVE"
                    ? "Hold Active"
                    : "Reserve Seats"}
                </button>
              )}
            </>
          )}

          {holdError && (
            <p className="error-notice" role="alert">
              {holdError}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}

export default EventDetailsPage;
