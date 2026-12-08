const express = require("express");
const eventController = require("../controllers/event.controller");
const holdController = require("../controllers/hold.controller");
const {
  authenticateToken,
  authorizeRoles,
} = require("../middleware/auth.middleware");

const router = express.Router();

// Public event browsing & live seat availability routes
router.get("/", eventController.getAllEvents);
router.get("/:id/availability", eventController.getEventAvailability);
router.get("/:id", eventController.getEventById);

// Authenticated user seat hold creation
router.post("/:id/holds", authenticateToken, holdController.createHold);

// Admin-only event management routes
router.post(
  "/",
  authenticateToken,
  authorizeRoles("ADMIN"),
  eventController.createEvent
);
router.put(
  "/:id",
  authenticateToken,
  authorizeRoles("ADMIN"),
  eventController.updateEvent
);
router.delete(
  "/:id",
  authenticateToken,
  authorizeRoles("ADMIN"),
  eventController.deleteEvent
);

module.exports = router;
