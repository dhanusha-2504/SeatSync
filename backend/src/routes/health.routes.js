const express = require("express");
const healthController = require("../controllers/health.controller");

const router = express.Router();

// Health-check endpoint: GET /api/health
router.get("/", healthController.checkHealth);

module.exports = router;
