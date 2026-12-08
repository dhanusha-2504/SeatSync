import { useState } from "react";
import { Link } from "react-router-dom";
import {
  formatEventDate,
  formatTicketPrice,
  getEventBannerImage,
} from "../utils/formatEvent";

/**
 * Dashboard-style booking card showing event image, booking reference,
 * ticket count, status pill, and safe cancellation confirmation.
 */
function BookingCard({ booking, onCancel, isCancelling }) {
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  const isConfirmed = booking.status === "CONFIRMED";
  const isCancelled = booking.status === "CANCELLED";

  const statusClass = isConfirmed
    ? "status-pill status-pill-confirmed"
    : isCancelled
    ? "status-pill status-pill-cancelled"
    : "status-pill status-pill-pending";

  const unitPriceText =
    booking.ticketPrice !== undefined
      ? formatTicketPrice(booking.ticketPrice)
      : "—";

  const eventImage = getEventBannerImage({
    id: booking.eventId,
    title: booking.eventName,
  });

  async function handleConfirmCancel() {
    await onCancel(booking);
    setConfirmingCancel(false);
  }

  return (
    <article className="booking-card booking-card-detailed">
      <div className="booking-card-layout">
        <div className="booking-thumb-wrap">
          <img
            src={eventImage}
            alt={booking.eventName || "Booked event"}
            className="booking-thumb"
          />
        </div>

        <div>
          <div className="booking-card-top">
            <div className="booking-card-main">
              <div className="booking-title-row">
                <h2 className="booking-event-name">{booking.eventName}</h2>
                <span className={statusClass}>{booking.status}</span>
              </div>

              <div className="booking-details-grid">
                <div>
                  <span className="booking-detail-label">Booking Ref</span>
                  <strong>#{booking.id}</strong>
                </div>
                <div>
                  <span className="booking-detail-label">Tickets</span>
                  <strong>{booking.quantity}</strong>
                </div>
                <div>
                  <span className="booking-detail-label">Ticket Price</span>
                  <strong>{unitPriceText}</strong>
                </div>
                <div>
                  <span className="booking-detail-label">Booking Date</span>
                  <strong>{formatEventDate(booking.createdAt)}</strong>
                </div>
                <div>
                  <span className="booking-detail-label">Event Date</span>
                  <strong>
                    {booking.eventDate
                      ? formatEventDate(booking.eventDate)
                      : "TBA"}
                  </strong>
                </div>
                <div>
                  <span className="booking-detail-label">Location</span>
                  <strong>{booking.eventLocation || "TBA"}</strong>
                </div>
              </div>

              {booking.eventRemainingSeats !== undefined &&
                booking.eventCapacity !== undefined && (
                  <p className="booking-meta-line">
                    Current event availability:{" "}
                    <strong>
                      {booking.eventRemainingSeats} / {booking.eventCapacity}
                    </strong>{" "}
                    seats
                  </p>
                )}
            </div>

            <div className="booking-actions-row">
              <Link
                to={`/events/${booking.eventId}`}
                className="btn btn-secondary btn-sm"
              >
                View Event
              </Link>

              {isConfirmed && !confirmingCancel && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={isCancelling}
                  onClick={() => setConfirmingCancel(true)}
                >
                  Cancel Booking
                </button>
              )}
            </div>
          </div>

          {isConfirmed && confirmingCancel && (
            <div className="booking-confirm-box" role="alertdialog">
              <p>
                Are you sure you want to cancel Booking #{booking.id} for{" "}
                <strong>{booking.quantity}</strong> seat(s)? These seats will be
                released back to the event.
              </p>
              <div className="booking-confirm-actions">
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={isCancelling}
                  onClick={handleConfirmCancel}
                >
                  {isCancelling ? "Cancelling..." : "Yes, Cancel Booking"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={isCancelling}
                  onClick={() => setConfirmingCancel(false)}
                >
                  Keep Booking
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

export default BookingCard;
