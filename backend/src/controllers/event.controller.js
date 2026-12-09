const eventService = require("../services/event.service");
const inventoryService = require("../services/inventory.service");
const holdService = require("../services/hold.service");

/**
 * POST /api/events (Admin only)
 */
async function createEvent(req, res, next) {
  try {
    const event = await eventService.createEvent(req.body || {});
    res.status(201).json({
      status: "ok",
      message: "Event created successfully.",
      event,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/events
 */
async function getAllEvents(req, res, next) {
  try {
    await holdService.expireOverdueHolds();
    const { page, limit } = req.query;
    const result = await eventService.getAllEvents({ page, limit });
    res.status(200).json({
      status: "ok",
      events: result.events,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/events/:id
 */
async function getEventById(req, res, next) {
  try {
    await holdService.expireOverdueHolds({ eventId: req.params.id });
    const event = await eventService.getEventById(req.params.id);
    res.status(200).json({
      status: "ok",
      event,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/events/:id/availability
 */
async function getEventAvailability(req, res, next) {
  try {
    await holdService.expireOverdueHolds({ eventId: req.params.id });
    const availability = await inventoryService.getEventAvailability(
      req.params.id
    );
    res.status(200).json({
      status: "ok",
      availability,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PUT /api/events/:id (Admin only)
 */
async function updateEvent(req, res, next) {
  try {
    await holdService.expireOverdueHolds({ eventId: req.params.id });
    const event = await eventService.updateEvent(
      req.params.id,
      req.body || {}
    );
    res.status(200).json({
      status: "ok",
      message: "Event updated successfully.",
      event,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/events/:id (Admin only)
 */
async function deleteEvent(req, res, next) {
  try {
    await eventService.deleteEvent(req.params.id);
    res.status(200).json({
      status: "ok",
      message: "Event deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  createEvent,
  getAllEvents,
  getEventById,
  getEventAvailability,
  updateEvent,
  deleteEvent,
};
