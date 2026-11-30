ALTER TABLE "ExternalCompetition" ADD COLUMN IF NOT EXISTS "origin" TEXT NOT NULL DEFAULT 'external';
ALTER TABLE "ExternalCompetition" ADD COLUMN IF NOT EXISTS "category" TEXT;
ALTER TABLE "ExternalCompetition" ADD COLUMN IF NOT EXISTS "country" TEXT;
ALTER TABLE "ExternalCompetition" ADD COLUMN IF NOT EXISTS "organizer" TEXT;
ALTER TABLE "ExternalCompetition" ADD COLUMN IF NOT EXISTS "monitoringScope" TEXT;
ALTER TABLE "ExternalCompetition" ADD COLUMN IF NOT EXISTS "coordinatorUserId" TEXT;
ALTER TABLE "ExternalCompetition" ADD COLUMN IF NOT EXISTS "methodologyNote" TEXT;
ALTER TABLE "ExternalCompetition" ADD COLUMN IF NOT EXISTS "syncEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ExternalCompetition" ADD COLUMN IF NOT EXISTS "syncIntervalHours" INTEGER;
ALTER TABLE "ExternalCompetition" ADD COLUMN IF NOT EXISTS "syncLockUntil" TIMESTAMP(3);
ALTER TABLE "ExternalCompetition" ADD COLUMN IF NOT EXISTS "nextSyncAt" TIMESTAMP(3);

ALTER TABLE "ExternalCompetitionFixture" ADD COLUMN IF NOT EXISTS "fmfMatchReportId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "ExternalCompetitionFixture_fmfMatchReportId_key" ON "ExternalCompetitionFixture"("fmfMatchReportId");

ALTER TABLE "ExternalCompetitionAthlete" ADD COLUMN IF NOT EXISTS "playerId" TEXT;
ALTER TABLE "ExternalCompetitionAthlete" ADD COLUMN IF NOT EXISTS "identityHistory" JSONB;
CREATE INDEX IF NOT EXISTS "ExternalCompetitionAthlete_playerId_idx" ON "ExternalCompetitionAthlete"("playerId");
ALTER TABLE "ExternalCompetitionAthlete" ADD CONSTRAINT "ExternalCompetitionAthlete_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;
