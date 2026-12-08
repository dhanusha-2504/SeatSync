const holdService = require("../services/hold.service");

/**
 * POST /api/events/:id/holds
 * Creates a temporary 10-minute seat hold for the authenticated user.
 */
async function createHold(req, res, next) {
  try {
    const { quantity } = req.body || {};
    const result = await holdService.createSeatHold({
      userId: req.user.id,
      eventId: req.params.id,
      quantity,
    });

    res.status(201).json({
      status: "ok",
      message: `Seats held for ${holdService.HOLD_TTL_MINUTES} minutes.`,
      hold: result.hold,
      remainingSeats: result.remainingSeats,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/holds
 * Lists holds belonging strictly to the authenticated user.
 */
async function getMyHolds(req, res, next) {
  try {
    const holds = await holdService.getUserHolds(req.user.id);
    res.status(200).json({
      status: "ok",
      holds,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/holds/:holdId
 * Returns one hold owned by the authenticated user.
 */
async function getHoldById(req, res, next) {
  try {
    const hold = await holdService.getHoldById({
      holdId: req.params.holdId,
      userId: req.user.id,
    });
    res.status(200).json({
      status: "ok",
      hold,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/holds/:holdId/cancel
 * Cancels an ACTIVE hold owned by the authenticated user and releases seats.
 */
async function cancelHold(req, res, next) {
  try {
    const result = await holdService.cancelSeatHold({
      holdId: req.params.holdId,
      userId: req.user.id,
    });
    res.status(200).json({
      status: "ok",
      message: "Seat hold cancelled and seats released.",
      hold: result.hold,
      remainingSeats: result.remainingSeats,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  createHold,
  getMyHolds,
  getHoldById,
  cancelHold,
};
