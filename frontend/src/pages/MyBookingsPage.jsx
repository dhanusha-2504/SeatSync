import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import BookingCard from "../components/BookingCard";
import { useAuth } from "../context/AuthContext";
import {
  cancelBooking,
  fetchEventAvailability,
  fetchMyBookings,
} from "../services/api";

function MyBookingsPage() {
  const { token, user, isAuthenticated, authLoading } = useAuth();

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
      setBookings([]);
      return;
    }

    setLoading(true);
    setErrorMessage("");
    try {
      const data = await fetchMyBookings(token, {
        status: statusFilter,
        timeframe: timeframeFilter,
        page,
        limit: 10,
      });
      setBookings(data.bookings || []);
      if (data.pagination) {
        setPagination(data.pagination);
      }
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
  const activeSeatsOnPage = bookings
    .filter((b) => b.status === "CONFIRMED")
    .reduce((sum, b) => sum + (Number(b.quantity) || 0), 0);

  return (
    <div className="container page-section">
      <div className="page-header-row">
        <div className="page-header">
          <span className="eyebrow-label">
            <span className="eyebrow-dot" aria-hidden="true" />
            Reservation Dashboard
          </span>
          <h1>My Bookings &amp; History</h1>
          <p className="page-subtitle">
            {isAuthenticated && user
              ? `Reservations for ${user.name} (${user.email}), ordered newest first.`
              : "View your confirmed and cancelled event reservations, newest first."}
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
            Please log in to view your booking history or cancel a reservation.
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
              <p className="booking-stat-label">Matching Bookings</p>
              <p className="booking-stat-value">{pagination.total}</p>
            </div>
            <div className="booking-stat-card">
              <p className="booking-stat-label">Confirmed (This Page)</p>
              <p className="booking-stat-value">{confirmedOnPage}</p>
            </div>
            <div className="booking-stat-card">
              <p className="booking-stat-label">Confirmed Seats (Page)</p>
              <p className="booking-stat-value">{activeSeatsOnPage}</p>
            </div>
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
