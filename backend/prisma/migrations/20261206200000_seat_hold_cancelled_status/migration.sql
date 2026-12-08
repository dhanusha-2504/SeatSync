-- Rename SeatHoldStatus enum value RELEASED -> CANCELLED to match hold lifecycle statuses
ALTER TYPE "SeatHoldStatus" RENAME VALUE 'RELEASED' TO 'CANCELLED';
