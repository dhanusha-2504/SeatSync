const bookingService = require("../services/booking.service");

/**
 * POST /api/holds/:holdId/confirm
 * Confirms an ACTIVE seat hold into a Booking using the Idempotency-Key header.
 */
async function confirmHold(req, res, next) {
  try {
    const idempotencyKey = req.get("Idempotency-Key");
    const result = await bookingService.confirmSeatHold({
      userId: req.user.id,
      holdId: req.params.holdId,
      idempotencyKey,
    });

    const statusCode = result.alreadyConfirmed ? 200 : 201;
    const message = result.alreadyConfirmed
      ? "Booking already confirmed."
      : "Booking confirmed successfully.";

    res.status(statusCode).json({
      status: "ok",
      message,
      booking: result.booking,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/bookings/my-bookings (and GET /api/bookings)
 * Lists bookings owned strictly by the authenticated user with filters and pagination.
 */
async function getMyBookings(req, res, next) {
  try {
    const { status, timeframe, page, limit } = req.query;
    const result = await bookingService.getUserBookings(req.user.id, {
      status,
      timeframe,
      page,
      limit,
    });
    res.status(200).json({
      status: "ok",
      bookings: result.bookings,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/bookings/:bookingId/cancel
 * Cancels a CONFIRMED booking owned by the authenticated user and releases seats.
 */
async function cancelBooking(req, res, next) {
  try {
    const result = await bookingService.cancelBooking({
      userId: req.user.id,
      bookingId: req.params.bookingId,
    });

    res.status(200).json({
      status: "ok",
      message: "Booking cancelled and seats released.",
      booking: result.booking,
      remainingSeats: result.remainingSeats,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  confirmHold,
  getMyBookings,
  cancelBooking,
};
