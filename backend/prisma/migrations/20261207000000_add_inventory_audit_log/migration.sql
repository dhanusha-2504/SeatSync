-- CreateTable
CREATE TABLE "InventoryAuditLog" (
    "id" SERIAL NOT NULL,
    "eventId" INTEGER NOT NULL,
    "performedByUserId" INTEGER NOT NULL,
    "previousRemaining" INTEGER NOT NULL,
    "correctedRemaining" INTEGER NOT NULL,
    "expectedRemaining" INTEGER NOT NULL,
    "difference" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InventoryAuditLog_eventId_createdAt_idx" ON "InventoryAuditLog"("eventId", "createdAt");

-- AddForeignKey
ALTER TABLE "InventoryAuditLog" ADD CONSTRAINT "InventoryAuditLog_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryAuditLog" ADD CONSTRAINT "InventoryAuditLog_performedByUserId_fkey" FOREIGN KEY ("performedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
