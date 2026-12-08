const express = require("express");
const holdController = require("../controllers/hold.controller");
const bookingController = require("../controllers/booking.controller");
const { authenticateToken } = require("../middleware/auth.middleware");

const router = express.Router();

// All hold & confirmation endpoints require verified user authentication
router.use(authenticateToken);

router.get("/", holdController.getMyHolds);
router.get("/:holdId", holdController.getHoldById);
router.post("/:holdId/cancel", holdController.cancelHold);
router.post("/:holdId/confirm", bookingController.confirmHold);

module.exports = router;
