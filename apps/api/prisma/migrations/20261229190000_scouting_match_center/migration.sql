ALTER TABLE "ExternalCompetitionClub"
  ADD COLUMN "crestUrl" TEXT,
  ADD COLUMN "crestVerifiedBy" TEXT;

ALTER TABLE "ExternalCompetitionFixture"
  ADD COLUMN "manualLive" JSONB,
  ADD COLUMN "liveVersion" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "ExternalMatchEvaluation"
  ADD COLUMN "strengths" TEXT,
  ADD COLUMN "improvements" TEXT;
