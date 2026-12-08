const express = require("express");
const bookingController = require("../controllers/booking.controller");
const { authenticateToken } = require("../middleware/auth.middleware");

const router = express.Router();

// All booking routes require verified user authentication
router.use(authenticateToken);

router.get("/my-bookings", bookingController.getMyBookings);
router.get("/", bookingController.getMyBookings);
router.post("/:bookingId/cancel", bookingController.cancelBooking);

module.exports = router;
