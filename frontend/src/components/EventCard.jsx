import { Link } from "react-router-dom";
import {
  formatEventDate,
  formatTicketPrice,
  getEventBannerImage,
  getEventCategory,
} from "../utils/formatEvent";

/**
 * Editorial event card displaying real backend event details from PostgreSQL.
 */
function EventCard({ event }) {
  const formattedPrice = formatTicketPrice(event.ticketPrice);
  const formattedDate = formatEventDate(event.eventDate);
  const bannerImage = getEventBannerImage(event);
  const category = getEventCategory(event);

  const remaining = Number(event.remainingSeats) || 0;
  const isSoldOut = remaining <= 0;
  const isLimited = remaining > 0 && remaining <= 5;

  const statusLabel = isSoldOut
    ? "Sold Out"
    : isLimited
    ? "Limited Seats"
    : "Available";

  const statusClass = isSoldOut
    ? "event-availability-pill event-availability-pill--soldout"
    : isLimited
    ? "event-availability-pill event-availability-pill--limited"
    : "event-availability-pill event-availability-pill--open";

  return (
    <article className="event-card">
      <div className="event-image-wrapper">
        <img src={bannerImage} alt={event.title} className="event-image" />
        <div className="event-image-overlay" aria-hidden="true" />

        <div className="event-card-badges">
          <span className="event-category-pill">{category}</span>
          <span className={statusClass}>
            {!isSoldOut && <span className="eyebrow-dot" aria-hidden="true" />}
            {statusLabel}
          </span>
        </div>

        <span className="event-price-float">{formattedPrice}</span>
      </div>

      <div className="event-card-body">
        <h2 className="event-card-title">{event.title}</h2>

        <ul className="event-meta-list">
          <li>
            <strong>Date</strong>
            <span className="event-meta-val">{formattedDate}</span>
          </li>
          <li>
            <strong>Location</strong>
            <span className="event-meta-val">{event.location}</span>
          </li>
          <li>
            <strong>Price</strong>
            <span className="event-meta-val">{formattedPrice}</span>
          </li>
          <li>
            <strong>Seats</strong>
            <span className="event-meta-val">
              {event.remainingSeats} / {event.capacity} seats left
            </span>
          </li>
        </ul>

        <div className="event-card-actions">
          <Link to={`/events/${event.id}`} className="btn btn-primary btn-full">
            View Details
          </Link>
        </div>
      </div>
    </article>
  );
}

export default EventCard;
