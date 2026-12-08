import { useCallback, useEffect, useState } from "react";
import EventCard from "../components/EventCard";
import { useAuth } from "../context/AuthContext";
import { createEvent, fetchEvents } from "../services/api";

function EventsPage() {
  const [events, setEvents] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 9,
    total: 0,
    totalPages: 1,
  });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");

  // Admin create-event form state
  const { user, token } = useAuth();
  const isAdmin = user?.role === "ADMIN";
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [createSuccess, setCreateSuccess] = useState("");
  const [formState, setFormState] = useState({
    title: "",
    description: "",
    location: "",
    eventDate: "",
    ticketPrice: "0",
    capacity: "50",
  });

  const loadEvents = useCallback(async (targetPage) => {
    setLoading(true);
    setErrorMessage("");
    try {
      const data = await fetchEvents({ page: targetPage, limit: 9 });
      setEvents(data.events || []);
      if (data.pagination) {
        setPagination(data.pagination);
      }
    } catch (error) {
      setErrorMessage(
        error.message || "Unable to load events from the server."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEvents(page);
  }, [page, loadEvents]);

  function handleFieldChange(e) {
    const { name, value } = e.target;
    setFormState((prev) => ({ ...prev, [name]: value }));
  }

  async function handleCreateSubmit(e) {
    e.preventDefault();
    setCreateError("");
    setCreateSuccess("");
    setCreating(true);

    try {
      const payload = {
        title: formState.title,
        description: formState.description,
        location: formState.location,
        eventDate: new Date(formState.eventDate).toISOString(),
        ticketPrice: Number(formState.ticketPrice),
        capacity: Number(formState.capacity),
      };

      const data = await createEvent(token, payload);
      setCreateSuccess(`Created "${data.event.title}" successfully.`);
      setFormState({
        title: "",
        description: "",
        location: "",
        eventDate: "",
        ticketPrice: "0",
        capacity: "50",
      });
      setPage(1);
      await loadEvents(1);
    } catch (error) {
      setCreateError(error.message || "Failed to create event.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="container page-section">
      <div className="page-header-row">
        <div className="page-header">
          <span className="eyebrow-label">
            <span className="eyebrow-dot" aria-hidden="true" />
            Live PostgreSQL Directory
          </span>
          <h1>Upcoming Campus Events</h1>
          <p className="page-subtitle">
            Browse live student workshops, concerts, showcases, and club
            gatherings with real-time seat availability.
          </p>
        </div>

        <div className="page-header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={loading}
            onClick={() => loadEvents(page)}
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>

          {isAdmin && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowCreateForm((prev) => !prev)}
            >
              {showCreateForm ? "Close Form" : "+ Create Event"}
            </button>
          )}
        </div>
      </div>

      {isAdmin && showCreateForm && (
        <section className="admin-create-card" aria-label="Create new event">
          <h2>Create New Event</h2>
          <form onSubmit={handleCreateSubmit} className="admin-form-grid">
            <div className="form-group">
              <label htmlFor="event-title" className="form-label">
                Title
              </label>
              <input
                id="event-title"
                name="title"
                type="text"
                className="form-input"
                value={formState.title}
                onChange={handleFieldChange}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="event-location" className="form-label">
                Location
              </label>
              <input
                id="event-location"
                name="location"
                type="text"
                className="form-input"
                value={formState.location}
                onChange={handleFieldChange}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="event-date" className="form-label">
                Event Date &amp; Time
              </label>
              <input
                id="event-date"
                name="eventDate"
                type="datetime-local"
                className="form-input"
                value={formState.eventDate}
                onChange={handleFieldChange}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="event-price" className="form-label">
                Ticket Price ($)
              </label>
              <input
                id="event-price"
                name="ticketPrice"
                type="number"
                min="0"
                step="0.01"
                className="form-input"
                value={formState.ticketPrice}
                onChange={handleFieldChange}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="event-capacity" className="form-label">
                Total Seat Capacity
              </label>
              <input
                id="event-capacity"
                name="capacity"
                type="number"
                min="1"
                step="1"
                className="form-input"
                value={formState.capacity}
                onChange={handleFieldChange}
                required
              />
            </div>

            <div className="form-group admin-form-full">
              <label htmlFor="event-description" className="form-label">
                Description
              </label>
              <textarea
                id="event-description"
                name="description"
                rows="3"
                className="form-input"
                value={formState.description}
                onChange={handleFieldChange}
                required
              />
            </div>

            <div className="admin-form-full">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={creating}
              >
                {creating ? "Creating Event..." : "Publish Event"}
              </button>
            </div>
          </form>

          {createError && (
            <p className="error-notice" role="alert">
              {createError}
            </p>
          )}
          {createSuccess && (
            <p className="success-notice" role="status">
              {createSuccess}
            </p>
          )}
        </section>
      )}

      {loading && (
        <div
          className="skeleton-grid"
          role="status"
          aria-label="Loading events..."
        >
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div className="skeleton-card" key={n}>
              <div className="skeleton-media" />
              <div className="skeleton-body">
                <div className="skeleton-line skeleton-line--title" />
                <div className="skeleton-line" />
                <div className="skeleton-line skeleton-line--short" />
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && errorMessage && (
        <div className="state-card state-card-error" role="alert">
          <h2>Unable to Load Events</h2>
          <p>{errorMessage}</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => loadEvents(page)}
          >
            Try Again
          </button>
        </div>
      )}

      {!loading && !errorMessage && events.length === 0 && (
        <div className="empty-state-card">
          <h2>No Events Available</h2>
          <p>
            There are no upcoming campus events listed right now. Please check
            back soon!
          </p>
        </div>
      )}

      {!loading && !errorMessage && events.length > 0 && (
        <>
          <div className="events-grid">
            {events.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>

          {pagination.totalPages > 1 && (
            <nav className="pagination-bar" aria-label="Events pagination">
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
                  setPage((prev) => Math.min(pagination.totalPages, prev + 1))
                }
              >
                Next &rarr;
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}

export default EventsPage;
