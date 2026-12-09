import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import EventCard from "../components/EventCard";
import { useAuth } from "../context/AuthContext";
import { fetchEvents } from "../services/api";
import { EVENT_CATEGORIES } from "../utils/formatEvent";

const PROCESS_STEPS = [
  {
    num: "01",
    title: "Select Your Event",
    description:
      "Browse upcoming experiences with live PostgreSQL seat counts and transparent pricing.",
  },
  {
    num: "02",
    title: "Hold Seats for 10 Min",
    description:
      "Lock your quantity atomically with a real-time countdown backed by the server clock.",
  },
  {
    num: "03",
    title: "Confirm Idempotently",
    description:
      "Review and finalize your reservation safely without duplicate charges or double bookings.",
  },
  {
    num: "04",
    title: "Track & Manage",
    description:
      "Access confirmed passes or release seats anytime from your My Bookings dashboard.",
  },
];

function HomePage() {
  const { user, isAuthenticated, logout } = useAuth();
  const location = useLocation();

  const [featuredEvents, setFeaturedEvents] = useState([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [eventsError, setEventsError] = useState("");

  const loadFeaturedEvents = useCallback(async () => {
    setLoadingEvents(true);
    setEventsError("");
    try {
      const data = await fetchEvents({ page: 1, limit: 6 });
      setFeaturedEvents(data.events || []);
    } catch (error) {
      setEventsError(
        error.message || "Unable to load featured events from the server."
      );
    } finally {
      setLoadingEvents(false);
    }
  }, []);

  useEffect(() => {
    loadFeaturedEvents();
  }, [loadFeaturedEvents]);

  useEffect(() => {
    if (!location.hash) return;
    const targetId = location.hash.replace("#", "");
    const el = document.getElementById(targetId);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth" });
    }
  }, [location.hash, location.key]);

  const totalOpenSeats = featuredEvents.reduce(
    (sum, ev) => sum + Math.max(0, Number(ev.remainingSeats) || 0),
    0
  );

  return (
    <div className="home-page">
      {/* Full-Screen Cinematic Hero */}
      <section className="hero-editorial" aria-label="SeatSync hero">
        <div className="hero-media" aria-hidden="true">
          <img
            src="/images/hero-experience.jpg"
            alt=""
            className="hero-bg-image"
          />
          <div className="hero-scrim" />
        </div>

        <div className="container hero-inner">
          <div className="hero-copy">
            <div className="hero-pill">
              <span className="eyebrow-dot" aria-hidden="true" />
              <span className="eyebrow-label">
                Live Event Discovery &amp; Reservations
              </span>
            </div>

            <h1 className="hero-title">
              MAKE EVERY MOMENT
              <span className="hero-title-accent">AN EXPERIENCE.</span>
            </h1>

            <p className="hero-description">
              Discover exciting events, secure your seats, and create
              unforgettable memories with SeatSync.
            </p>

            <div className="hero-actions">
              <Link to="/events" className="btn btn-primary btn-lg">
                EXPLORE EVENTS
              </Link>
              <a href="#how-it-works" className="btn btn-secondary btn-lg">
                HOW IT WORKS
              </a>
            </div>
          </div>

          <aside className="hero-aside-card" aria-label="Live platform pulse">
            <p className="hero-aside-label">Live Availability Pulse</p>
            <p className="hero-aside-stat">
              {loadingEvents
                ? "Syncing..."
                : `${featuredEvents.length} Live Events`}
            </p>
            <p className="hero-aside-sub">
              {eventsError
                ? "Backend connection unavailable."
                : `${totalOpenSeats} open seats verified directly from PostgreSQL.`}
            </p>
            <div className="hero-aside-metrics">
              <div>
                <span className="hero-metric-val">10 MIN</span>
                <span className="hero-metric-key">Atomic Seat Hold</span>
              </div>
              <div>
                <span className="hero-metric-val">100%</span>
                <span className="hero-metric-key">Idempotent Confirm</span>
              </div>
            </div>
          </aside>
        </div>

        <a
          href="#featured-events"
          className="scroll-indicator"
          aria-label="Scroll to featured events"
        >
          <span>Scroll</span>
          <span className="scroll-indicator-line" aria-hidden="true" />
        </a>
      </section>

      {isAuthenticated && user && (
        <div className="container">
          <section
            className="signed-in-banner"
            aria-label="Signed-in user info"
          >
            <div>
              <p className="signed-in-title">
                Signed in as <strong>{user.name}</strong>
              </p>
              <p className="signed-in-email">{user.email}</p>
            </div>
            <div className="signed-in-actions">
              <Link to="/my-bookings" className="btn btn-primary btn-sm">
                My Bookings
              </Link>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={logout}
              >
                Logout
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Featured Events Section */}
      <section
        id="featured-events"
        className="home-band"
        aria-labelledby="featured-heading"
      >
        <div className="container">
          <div className="section-header-row">
            <div>
              <span className="eyebrow-label">
                <span className="eyebrow-dot" aria-hidden="true" />
                Live From PostgreSQL
              </span>
              <h2 id="featured-heading" className="section-heading">
                FIND YOUR NEXT EXPERIENCE.
              </h2>
              <p className="section-subtitle">
                Explore events worth remembering.
              </p>
            </div>

            <Link to="/events" className="btn btn-secondary">
              View All Events &rarr;
            </Link>
          </div>

          {loadingEvents && (
            <div className="skeleton-grid" role="status" aria-label="Loading featured events">
              {[1, 2, 3].map((n) => (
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

          {!loadingEvents && eventsError && (
            <div className="state-card state-card-error" role="alert">
              <h3>Unable to Load Featured Events</h3>
              <p>{eventsError}</p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={loadFeaturedEvents}
              >
                Try Again
              </button>
            </div>
          )}

          {!loadingEvents && !eventsError && featuredEvents.length === 0 && (
            <div className="empty-state-card">
              <h3>No Upcoming Events Yet</h3>
              <p>
                No events are currently scheduled in the database. Check back
                soon or explore the events directory.
              </p>
              <Link to="/events" className="btn btn-primary">
                Go to Events
              </Link>
            </div>
          )}

          {!loadingEvents && !eventsError && featuredEvents.length > 0 && (
            <div className="events-grid">
              {featuredEvents.map((event) => (
                <EventCard key={event.id} event={event} />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Event Categories Section */}
      <section
        id="categories"
        className="home-band home-band--surface"
        aria-labelledby="categories-heading"
      >
        <div className="container">
          <div className="section-header-row">
            <div>
              <span className="eyebrow-label">
                <span className="eyebrow-dot" aria-hidden="true" />
                Curated Disciplines
              </span>
              <h2 id="categories-heading" className="section-heading">
                EXPLORE BY CATEGORY.
              </h2>
              <p className="section-subtitle">
                From acoustic twilight stages to robotics showcases and studio
                workshops.
              </p>
            </div>
          </div>

          <div className="categories-grid">
            {EVENT_CATEGORIES.map((category) => (
              <Link
                key={category.key}
                to="/events"
                className="category-card"
              >
                <img
                  src={category.image}
                  alt={`${category.label} events`}
                  className="category-card-img"
                />
                <div className="category-card-scrim" aria-hidden="true" />
                <div className="category-card-content">
                  <div className="category-card-top">
                    <h3 className="category-card-name">{category.label}</h3>
                    <span className="category-card-arrow" aria-hidden="true">
                      &rarr;
                    </span>
                  </div>
                  <p className="category-card-tagline">{category.tagline}</p>
                </div>
              </Link>
            ))}
          </div>

          <p className="category-api-note">
            Note: Category badges on events are inferred from event titles and
            descriptions on the client—the current backend{" "}
            <code>/api/events</code> endpoint serves all events sorted by date
            without server-side category filtering.
          </p>
        </div>
      </section>

      {/* How It Works & About Section */}
      <section
        id="how-it-works"
        className="home-band"
        aria-labelledby="about-heading"
      >
        <div id="about" className="container editorial-split">
          <div>
            <span className="eyebrow-label">
              <span className="eyebrow-dot" aria-hidden="true" />
              About SeatSync
            </span>
            <h2 id="about-heading" className="section-heading">
              BUILT FOR REAL-TIME PRECISION.
            </h2>
            <p className="editorial-manifesto">
              &ldquo;Real-time seat holds, zero overselling, and calm clarity
              from discovery to check-in.&rdquo;
            </p>
            <p className="section-subtitle">
              SeatSync pairs editorial event discovery with PostgreSQL
              transactional seat locking, automatic hold expiration, and
              idempotent booking confirmation.
            </p>
          </div>

          <div className="process-steps-grid">
            {PROCESS_STEPS.map((step) => (
              <article className="process-step-card" key={step.num}>
                <p className="process-step-num">{step.num}</p>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

export default HomePage;
