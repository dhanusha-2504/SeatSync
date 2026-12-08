const { prisma } = require("../config/database");
const { createHttpError } = require("./auth.service");
const inventoryService = require("./inventory.service");
const holdService = require("./hold.service");

async function getDatabaseNow(tx) {
  if (typeof tx.$queryRaw === "function") {
    const rows = await tx.$queryRaw`SELECT NOW() AS now`;
    if (Array.isArray(rows) && rows[0] && rows[0].now) {
      return new Date(rows[0].now);
    }
  }
  return new Date();
}

function validateCorrectionReason(rawReason) {
  if (typeof rawReason !== "string") {
    throw createHttpError(
      400,
      "A correction reason is required to audit inventory changes."
    );
  }
  const trimmed = rawReason.trim();
  if (trimmed.length < 5 || trimmed.length > 500) {
    throw createHttpError(
      400,
      "Correction reason must be between 5 and 500 characters."
    );
  }
  return trimmed;
}

/**
 * Calculates expected remaining seats for one event inside a transaction:
 *   Expected Remaining = Capacity - ACTIVE unexpired holds - CONFIRMED bookings
 *
 * Never counts EXPIRED/CANCELLED holds, CANCELLED bookings, or CONFIRMED holds twice.
 */
async function calculateEventReconciliation(tx, event, dbNow) {
  const [activeHoldAgg, confirmedBookingAgg] = await Promise.all([
    tx.seatHold.aggregate({
      where: {
        eventId: event.id,
        status: "ACTIVE",
        expiresAt: { gt: dbNow },
      },
      _sum: { quantity: true },
    }),
    tx.booking.aggregate({
      where: {
        eventId: event.id,
        status: "CONFIRMED",
      },
      _sum: { quantity: true },
    }),
  ]);

  const activeHeldSeats = activeHoldAgg._sum.quantity || 0;
  const confirmedBookedSeats = confirmedBookingAgg._sum.quantity || 0;
  const calculatedRemainingSeats =
    event.capacity - activeHeldSeats - confirmedBookedSeats;
  const storedRemainingSeats = event.remainingSeats;
  const difference = storedRemainingSeats - calculatedRemainingSeats;
  const consistencyStatus = difference === 0 ? "CONSISTENT" : "MISMATCH";

  return {
    eventId: event.id,
    eventName: event.title,
    capacity: event.capacity,
    storedRemainingSeats,
    calculatedRemainingSeats,
    activeHeldSeats,
    confirmedBookedSeats,
    difference,
    consistencyStatus,
  };
}

/**
 * Generates an administrator reconciliation report across all events
 * without silently modifying Event.remainingSeats.
 */
async function getReconciliationReport() {
  // Reclaim any overdue ACTIVE holds before evaluating expected availability
  await holdService.expireOverdueHolds();

  return prisma.$transaction(async (tx) => {
    const dbNow = await getDatabaseNow(tx);
    const events = await tx.event.findMany({
      orderBy: { id: "asc" },
    });

    const report = [];
    let consistentCount = 0;
    let mismatchCount = 0;

    for (const event of events) {
      const entry = await calculateEventReconciliation(tx, event, dbNow);
      report.push(entry);

      if (entry.consistencyStatus === "CONSISTENT") {
        consistentCount += 1;
      } else {
        mismatchCount += 1;
        console.warn(
          `[${dbNow.toISOString()}] [InventoryReconciliation] Mismatch detected eventId=${entry.eventId} storedRemaining=${entry.storedRemainingSeats} calculatedRemaining=${entry.calculatedRemainingSeats} difference=${entry.difference}`
        );
      }
    }

    return {
      checkedAt: dbNow.toISOString(),
      summary: {
        totalEvents: report.length,
        consistentCount,
        mismatchCount,
      },
      report,
    };
  });
}

/**
 * Safely corrects an event's stored remainingSeats to match authoritative holds
 * and bookings inside a transaction, recording an InventoryAuditLog entry.
 */
async function correctEventInventory({ eventId, adminUserId, reason }) {
  const parsedEventId = inventoryService.parseEventId(eventId);
  const validReason = validateCorrectionReason(reason);

  // Reclaim overdue holds first using the standard hold expiration transaction
  await holdService.expireOverdueHolds({ eventId: parsedEventId });

  return prisma.$transaction(async (tx) => {
    const dbNow = await getDatabaseNow(tx);

    // Lock the event row in PostgreSQL during reconciliation correction
    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw`
        SELECT "id" FROM "Event" WHERE "id" = ${parsedEventId} FOR UPDATE
      `;
    }

    const event = await tx.event.findUnique({
      where: { id: parsedEventId },
    });

    if (!event) {
      throw createHttpError(404, "Event not found.");
    }

    const reconciliation = await calculateEventReconciliation(tx, event, dbNow);

    if (
      reconciliation.calculatedRemainingSeats < 0 ||
      reconciliation.calculatedRemainingSeats > event.capacity
    ) {
      throw createHttpError(
        409,
        "Cannot safely correct inventory: active holds and confirmed bookings exceed event capacity."
      );
    }

    if (reconciliation.difference === 0) {
      return {
        corrected: false,
        message: "Inventory is already consistent. No correction needed.",
        reconciliation,
      };
    }

    await tx.event.update({
      where: { id: parsedEventId },
      data: { remainingSeats: reconciliation.calculatedRemainingSeats },
    });

    const auditLog = await tx.inventoryAuditLog.create({
      data: {
        eventId: parsedEventId,
        performedByUserId: adminUserId,
        previousRemaining: reconciliation.storedRemainingSeats,
        correctedRemaining: reconciliation.calculatedRemainingSeats,
        expectedRemaining: reconciliation.calculatedRemainingSeats,
        difference: reconciliation.difference,
        reason: validReason,
      },
    });

    console.log(
      `[${dbNow.toISOString()}] [InventoryAudit] Corrected eventId=${parsedEventId} adminUserId=${adminUserId} previousRemaining=${reconciliation.storedRemainingSeats} correctedRemaining=${reconciliation.calculatedRemainingSeats}`
    );

    return {
      corrected: true,
      message: "Inventory corrected and audit log recorded.",
      auditLog,
      reconciliation: {
        ...reconciliation,
        storedRemainingSeats: reconciliation.calculatedRemainingSeats,
        difference: 0,
        consistencyStatus: "CONSISTENT",
      },
    };
  });
}

/**
 * Fetches recorded inventory correction audit logs for administrators.
 */
async function getAuditLogs({ eventId, page = 1, limit = 20 } = {}) {
  const where = {};
  if (eventId !== undefined) {
    where.eventId = inventoryService.parseEventId(eventId);
  }

  const parsedPage = Number(page);
  const parsedLimit = Number(limit);
  const safePage =
    Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const safeLimit =
    Number.isInteger(parsedLimit) && parsedLimit > 0
      ? Math.min(parsedLimit, 50)
      : 20;
  const skip = (safePage - 1) * safeLimit;

  const [logs, total] = await Promise.all([
    prisma.inventoryAuditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: safeLimit,
      include: {
        event: { select: { id: true, title: true } },
      },
    }),
    prisma.inventoryAuditLog.count({ where }),
  ]);

  return {
    auditLogs: logs,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

module.exports = {
  getReconciliationReport,
  correctEventInventory,
  getAuditLogs,
};
