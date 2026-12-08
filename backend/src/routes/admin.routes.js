const express = require("express");
const adminController = require("../controllers/admin.controller");
const {
  authenticateToken,
  authorizeRoles,
} = require("../middleware/auth.middleware");

const router = express.Router();

// Protect all administrator inventory endpoints with JWT + ADMIN role check
router.use(authenticateToken, authorizeRoles("ADMIN"));

router.get(
  "/inventory/reconciliation",
  adminController.getInventoryReconciliation
);
router.post(
  "/inventory/reconciliation/:eventId/correct",
  adminController.correctEventInventory
);
router.get("/inventory/audit-logs", adminController.getInventoryAuditLogs);

module.exports = router;
