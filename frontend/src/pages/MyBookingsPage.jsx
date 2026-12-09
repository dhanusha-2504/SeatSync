import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import BookingCard from "../components/BookingCard";
import { useAuth } from "../context/AuthContext";
import {
  cancelBooking,
  cancelSeatHold,
  fetchEventAvailability,
  fetchMyBookings,
  fetchMyHolds,
} from "../services/api";
import { formatEventDate, getEventBannerImage } from "../utils/formatEvent";

function formatCountdown(millisecondsRemaining) {
  const totalSeconds = Math.max(0, Math.ceil(millisecondsRemaining / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(
    2,
    "0"
  )}`;
}

function MyBookingsPage() {
  const { token, user, isAuthenticated, authLoading } = useAuth();

  const [holds, setHolds] = useState([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [cancellingHoldId, setCancellingHoldId] = useState(null);

  const [bookings, setBookings] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [timeframeFilter, setTimeframeFilter] = useState("ALL");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [cancellingId, setCancellingId] = useState(null);

  const loadBookings = useCallback(async () => {
    if (!token || !isAuthenticated) {
      setHolds([]);
      setBookings([]);
      return;
    }

    setLoading(true);
    setErrorMessage("");
    try {
      const [bookingsData, holdsData] = await Promise.all([
        fetchMyBookings(token, {
          status: statusFilter,
          timeframe: timeframeFilter,
          page,
          limit: 10,
        }),
        fetchMyHolds(token).catch(() => ({ holds: [] })),
      ]);
      setBookings(bookingsData.bookings || []);
      if (bookingsData.pagination) {
        setPagination(bookingsData.pagination);
      }
      setHolds(holdsData.holds || []);
      setNowMs(Date.now());
    } catch (error) {
      setErrorMessage(
        error.message || "Unable to load your bookings from the server."
      );
    } finally {
      setLoading(false);
    }
  }, [token, isAuthenticated, statusFilter, timeframeFilter, page]);

  useEffect(() => {
    if (!authLoading) {
      loadBookings();
    }
  }, [authLoading, loadBookings]);

  const unconfirmedHolds = holds.filter((h) => h.status !== "CONFIRMED");
  const hasActiveHold = unconfirmedHolds.some((h) => h.status === "ACTIVE");

  useEffect(() => {
    if (!hasActiveHold) return;
    const intervalId = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(intervalId);
  }, [hasActiveHold]);

  function handleStatusChange(e) {
    setStatusFilter(e.target.value);
    setPage(1);
    setSuccessMessage("");
  }

  function handleTimeframeChange(e) {
    setTimeframeFilter(e.target.value);
    setPage(1);
    setSuccessMessage("");
  }

  function handleResetFilters() {
    setStatusFilter("ALL");
    setTimeframeFilter("ALL");
    setPage(1);
  }

  async function handleCancelHold(hold) {
    if (!token || cancellingHoldId !== null) return;

    setErrorMessage("");
    setSuccessMessage("");
    setCancellingHoldId(hold.id);

    try {
      const result = await cancelSeatHold(token, hold.id);
      await loadBookings();
      const eventTitle = hold.event?.title || `Event #${hold.eventId}`;
      setSuccessMessage(
        `Hold #${hold.id} cancelled. ${hold.quantity} seat(s) returned to "${eventTitle}" (${result.remainingSeats} seat(s) now available).`
      );
    } catch (error) {
      setErrorMessage(error.message || "Unable to cancel seat hold.");
      await loadBookings();
    } finally {
      setCancellingHoldId(null);
    }
  }

  async function handleCancelBooking(booking) {
    if (!token || cancellingId !== null) return;

    setErrorMessage("");
    setSuccessMessage("");
    setCancellingId(booking.id);

    try {
      const result = await cancelBooking(token, booking.id);

      let updatedRemaining = result.remainingSeats;
      try {
        const availData = await fetchEventAvailability(booking.eventId);
        if (availData.availability) {
          updatedRemaining = availData.availability.remainingSeats;
        }
      } catch {
        // Keep remainingSeats returned by cancelBooking if availability poll fails
      }

      await loadBookings();

      setSuccessMessage(
        `Booking #${booking.id} cancelled. ${booking.quantity} seat(s) returned to "${booking.eventName}" (${updatedRemaining} seat(s) now available).`
      );
    } catch (error) {
      setErrorMessage(error.message || "Unable to cancel booking.");
      await loadBookings();
    } finally {
      setCancellingId(null);
    }
  }

  const hasActiveFilters =
    statusFilter !== "ALL" || timeframeFilter !== "ALL";

  const confirmedOnPage = bookings.filter(
    (b) => b.status === "CONFIRMED"
  ).length;
  const activeHoldsCount = unconfirmedHolds.filter(
    (h) => h.status === "ACTIVE"
  ).length;

  return (
    <div className="container page-section">
      <div className="page-header-row">
        <div className="page-header">
          <span className="eyebrow-label">
            <span className="eyebrow-dot" aria-hidden="true" />
            Reservation Dashboard
          </span>
          <h1>My Bookings &amp; Seat Holds</h1>
          <p className="page-subtitle">
            {isAuthenticated && user
              ? `Active holds and booking history for ${user.name} (${user.email}).`
              : "View your temporary seat holds and confirmed or cancelled event reservations."}
          </p>
        </div>

        {isAuthenticated && (
          <div className="page-header-actions">
            <Link to="/events" className="btn btn-primary btn-sm">
              Explore Events
            </Link>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={loading}
              onClick={loadBookings}
            >
              {loading ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        )}
      </div>

      {!authLoading && !isAuthenticated && (
        <div className="empty-state-card">
          <h2>Sign In Required</h2>
          <p>
            Please log in to view your seat holds, booking history, or cancel a
            reservation.
          </p>
          <Link to="/login" className="btn btn-primary">
            Go to Login
          </Link>
        </div>
      )}

      {isAuthenticated && (
        <section className="bookings-section" aria-label="User booking history">
          <div className="bookings-stats-grid" aria-label="Booking summary">
            <div className="booking-stat-card">
              <p className="booking-stat-label">Active Seat Holds</p>
              <p className="booking-stat-value">{activeHoldsCount}</p>
            </div>
            <div className="booking-stat-card">
              <p className="booking-stat-label">Matching Bookings</p>
              <p className="booking-stat-value">{pagination.total}</p>
            </div>
            <div className="booking-stat-card">
              <p className="booking-stat-label">Confirmed (This Page)</p>
              <p className="booking-stat-value">{confirmedOnPage}</p>
            </div>
          </div>

          {/* User Seat Holds Section */}
          <section
            className="holds-section"
            aria-label="User seat holds"
          >
            <div className="holds-section-header">
              <h2>Seat Holds</h2>
              <span className="holds-section-meta">
                {unconfirmedHolds.length} unconfirmed hold(s)
              </span>
            </div>

            {!loading && unconfirmedHolds.length === 0 ? (
              <p className="holds-empty-note">
                You have no active, expired, or cancelled seat holds right now.
              </p>
            ) : (
              <div className="bookings-list">
                {unconfirmedHolds.map((hold) => {
                  const isActive = hold.status === "ACTIVE";
                  const isCancelled = hold.status === "CANCELLED";
                  const remainingMs = Math.max(
                    0,
                    new Date(hold.expiresAt).getTime() - nowMs
                  );
                  const eventTitle =
                    hold.event?.title || `Event #${hold.eventId}`;
                  const eventLocation = hold.event?.location || "TBA";
                  const holdImage = getEventBannerImage({
                    id: hold.eventId,
                    title: eventTitle,
                  });
                  const statusClass = isActive
                    ? "status-pill status-pill-confirmed"
                    : isCancelled
                    ? "status-pill status-pill-cancelled"
                    : "status-pill status-pill-pending";

                  return (
                    <article
                      key={`hold-${hold.id}`}
                      className="booking-card booking-card-detailed"
                    >
                      <div className="booking-card-layout">
                        <div className="booking-thumb-wrap">
                          <img
                            src={holdImage}
                            alt={eventTitle}
                            className="booking-thumb"
                          />
                        </div>

                        <div className="booking-card-top">
                          <div className="booking-card-main">
                            <div className="booking-title-row">
                              <h3 className="booking-event-name">
                                {eventTitle}
                              </h3>
                              <span className={statusClass}>{hold.status}</span>
                            </div>

                            <div className="booking-details-grid">
                              <div>
                                <span className="booking-detail-label">
                                  Hold Ref
                                </span>
                                <strong>Hold #{hold.id}</strong>
                              </div>
                              <div>
                                <span className="booking-detail-label">
                                  Seats Held
                                </span>
                                <strong>{hold.quantity}</strong>
                              </div>
                              <div>
                                <span className="booking-detail-label">
                                  Location
                                </span>
                                <strong>{eventLocation}</strong>
                              </div>
                              <div>
                                <span className="booking-detail-label">
                                  Expires At
                                </span>
                                <strong>
                                  {formatEventDate(hold.expiresAt)}
                                </strong>
                              </div>
                            </div>

                            {isActive && (
                              <p className="hold-timer" role="timer">
                                Expires in{" "}
                                <strong>{formatCountdown(remainingMs)}</strong>
                              </p>
                            )}
                          </div>

                          <div className="booking-actions-row">
                            <Link
                              to={`/events/${hold.eventId}`}
                              className="btn btn-primary btn-sm"
                            >
                              {isActive ? "Confirm Booking" : "View Event"}
                            </Link>

                            {isActive && (
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                disabled={cancellingHoldId === hold.id}
                                onClick={() => handleCancelHold(hold)}
                              >
                                {cancellingHoldId === hold.id
                                  ? "Cancelling..."
                                  : "Cancel Hold"}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <div className="holds-section-header" style={{ marginTop: "2rem" }}>
            <h2>Bookings</h2>
            <span className="holds-section-meta">
              {pagination.total} total record(s)
            </span>
          </div>

          <div className="bookings-filters-bar">
            <div className="filter-group">
              <label htmlFor="status-filter" className="form-label">
                Status
              </label>
              <select
                id="status-filter"
                className="form-input filter-select"
                value={statusFilter}
                onChange={handleStatusChange}
              >
                <option value="ALL">All Statuses</option>
                <option value="CONFIRMED">Confirmed</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>

            <div className="filter-group">
              <label htmlFor="timeframe-filter" className="form-label">
                Event Time
              </label>
              <select
                id="timeframe-filter"
                className="form-input filter-select"
                value={timeframeFilter}
                onChange={handleTimeframeChange}
              >
                <option value="ALL">All Events</option>
                <option value="UPCOMING">Upcoming Events</option>
                <option value="PAST">Past Events</option>
              </select>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleResetFilters}
              >
                Reset Filters
              </button>
            )}
          </div>

          {successMessage && (
            <p className="success-notice" role="status">
              {successMessage}
            </p>
          )}

          {errorMessage && (
            <div className="state-card state-card-error" role="alert">
              <h2>Unable to Load Bookings</h2>
              <p>{errorMessage}</p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={loadBookings}
              >
                Try Again
              </button>
            </div>
          )}

          {loading && (
            <div
              className="skeleton-grid"
              role="status"
              aria-label="Loading your booking history..."
            >
              {[1, 2].map((n) => (
                <div
                  className="skeleton-card"
                  key={n}
                  style={{ gridColumn: "1 / -1" }}
                >
                  <div className="skeleton-body">
                    <div className="skeleton-line skeleton-line--title" />
                    <div className="skeleton-line" />
                    <div className="skeleton-line skeleton-line--short" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {!loading && !errorMessage && bookings.length === 0 && (
            <div className="empty-state-card">
              <h2>
                {hasActiveFilters
                  ? "No Matching Bookings"
                  : "No Bookings Yet"}
              </h2>
              <p>
                {hasActiveFilters
                  ? "No bookings match your selected status or event time filter."
                  : "You haven't confirmed any event seats yet. Explore upcoming campus events to reserve your spot!"}
              </p>
              {hasActiveFilters ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleResetFilters}
                >
                  Show All Bookings
                </button>
              ) : (
                <Link to="/events" className="btn btn-primary">
                  Browse Events
                </Link>
              )}
            </div>
          )}

          {!loading && !errorMessage && bookings.length > 0 && (
            <>
              <div className="bookings-list">
                {bookings.map((booking) => (
                  <BookingCard
                    key={booking.id}
                    booking={booking}
                    onCancel={handleCancelBooking}
                    isCancelling={cancellingId === booking.id}
                  />
                ))}
              </div>

              {pagination.totalPages > 1 && (
                <nav
                  className="pagination-bar"
                  aria-label="Bookings pagination"
                >
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={page <= 1}
                    onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                  >
                    &larr; Previous
                  </button>
                  <span className="pagination-info">
                    Page {pagination.page} of {pagination.totalPages}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={page >= pagination.totalPages}
                    onClick={() =>
                      setPage((prev) =>
                        Math.min(pagination.totalPages, prev + 1)
                      )
                    }
                  >
                    Next &rarr;
                  </button>
                </nav>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}

export default MyBookingsPage;
