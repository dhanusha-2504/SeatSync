const reconciliationService = require("../services/reconciliation.service");

/**
 * GET /api/admin/inventory/reconciliation
 * Returns a consistency report comparing stored Event.remainingSeats against
 * active unexpired holds and confirmed bookings.
 */
async function getInventoryReconciliation(req, res, next) {
  try {
    const result = await reconciliationService.getReconciliationReport();
    res.status(200).json({
      status: "ok",
      checkedAt: result.checkedAt,
      summary: result.summary,
      report: result.report,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/admin/inventory/reconciliation/:eventId/correct
 * Safely repairs an event's remainingSeats inside a transaction and logs an audit entry.
 */
async function correctEventInventory(req, res, next) {
  try {
    const { reason } = req.body || {};
    const result = await reconciliationService.correctEventInventory({
      eventId: req.params.eventId,
      adminUserId: req.user.id,
      reason,
    });

    res.status(200).json({
      status: "ok",
      corrected: result.corrected,
      message: result.message,
      auditLog: result.auditLog || null,
      reconciliation: result.reconciliation,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/admin/inventory/audit-logs
 * Lists historical inventory correction audit logs.
 */
async function getInventoryAuditLogs(req, res, next) {
  try {
    const { eventId, page, limit } = req.query;
    const result = await reconciliationService.getAuditLogs({
      eventId,
      page,
      limit,
    });
    res.status(200).json({
      status: "ok",
      auditLogs: result.auditLogs,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getInventoryReconciliation,
  correctEventInventory,
  getInventoryAuditLogs,
};
