CREATE TABLE "BostonTvCompetitionGrant" (
  "itemId" TEXT NOT NULL REFERENCES "BostonTvPlaylistItem"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "screenId" TEXT NOT NULL REFERENCES "BostonTvScreen"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "digest" TEXT NOT NULL,
  "approvedBy" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("itemId", "screenId")
);
CREATE INDEX "BostonTvCompetitionGrant_screenId_idx" ON "BostonTvCompetitionGrant"("screenId");
