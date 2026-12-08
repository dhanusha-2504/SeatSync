-- Store SeatHold.expiresAt with explicit time zone so raw SQL comparisons against NOW()
-- remain accurate regardless of PostgreSQL's session TimeZone setting.
ALTER TABLE "SeatHold"
ALTER COLUMN "expiresAt" TYPE TIMESTAMPTZ(3)
USING "expiresAt" AT TIME ZONE 'UTC';
