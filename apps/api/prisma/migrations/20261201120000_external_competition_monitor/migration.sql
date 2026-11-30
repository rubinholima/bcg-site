-- CreateTable
CREATE TABLE "ExternalCompetition" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "federation" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "season" TEXT NOT NULL,
    "startsOn" TIMESTAMP(3),
    "endsOn" TIMESTAMP(3),
    "sourceUrl" TEXT,
    "provenance" JSONB,
    "lastSyncAt" TIMESTAMP(3),
    "lastSyncStatus" TEXT,
    "lastSyncError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ExternalCompetition_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExternalCompetitionGroup" (
    "id" TEXT NOT NULL,
    "competitionId" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT,
    "sortOrder" INTEGER NOT NULL,
    CONSTRAINT "ExternalCompetitionGroup_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExternalCompetitionClub" (
    "id" TEXT NOT NULL,
    "competitionId" TEXT NOT NULL,
    "groupId" TEXT,
    "sourceKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "state" TEXT,
    CONSTRAINT "ExternalCompetitionClub_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExternalCompetitionFixture" (
    "id" TEXT NOT NULL,
    "competitionId" TEXT NOT NULL,
    "groupId" TEXT,
    "sourceKey" TEXT NOT NULL,
    "phase" TEXT NOT NULL DEFAULT 'group',
    "matchNumber" TEXT,
    "kickoffAt" TIMESTAMP(3),
    "dateLabel" TEXT,
    "timeLabel" TEXT,
    "venue" TEXT,
    "homeClubId" TEXT,
    "awayClubId" TEXT,
    "homeLabel" TEXT,
    "awayLabel" TEXT,
    "homeScore" INTEGER,
    "awayScore" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "sourceUrl" TEXT,
    CONSTRAINT "ExternalCompetitionFixture_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExternalCompetitionAthlete" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "federation" TEXT NOT NULL,
    "sourceIdentity" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "birthDate" TEXT,
    "currentClub" TEXT,
    "position" TEXT,
    "prospectId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ExternalCompetitionAthlete_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExternalCompetitionRosterEntry" (
    "id" TEXT NOT NULL,
    "fixtureId" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "athleteId" TEXT NOT NULL,
    "shirtNumber" INTEGER,
    "role" TEXT NOT NULL DEFAULT 'unknown',
    "provisional" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "ExternalCompetitionRosterEntry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExternalMatchAssignment" (
    "id" TEXT NOT NULL,
    "fixtureId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deadlineAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'pending',
    "history" JSONB,
    "notice" JSONB,
    CONSTRAINT "ExternalMatchAssignment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExternalMatchEvaluation" (
    "id" TEXT NOT NULL,
    "fixtureId" TEXT NOT NULL,
    "athleteId" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "evaluatorUserId" TEXT NOT NULL,
    "score" DOUBLE PRECISION,
    "position" TEXT,
    "observation" TEXT,
    "recommendation" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ExternalMatchEvaluation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ExternalCompetition_tenantId_sourceKey_key" ON "ExternalCompetition"("tenantId", "sourceKey");
CREATE INDEX "ExternalCompetition_tenantId_season_idx" ON "ExternalCompetition"("tenantId", "season");
CREATE UNIQUE INDEX "ExternalCompetitionGroup_competitionId_sourceKey_key" ON "ExternalCompetitionGroup"("competitionId", "sourceKey");
CREATE UNIQUE INDEX "ExternalCompetitionClub_competitionId_sourceKey_key" ON "ExternalCompetitionClub"("competitionId", "sourceKey");
CREATE UNIQUE INDEX "ExternalCompetitionFixture_competitionId_sourceKey_key" ON "ExternalCompetitionFixture"("competitionId", "sourceKey");
CREATE INDEX "ExternalCompetitionFixture_competitionId_kickoffAt_idx" ON "ExternalCompetitionFixture"("competitionId", "kickoffAt");
CREATE UNIQUE INDEX "ExternalCompetitionAthlete_tenantId_federation_sourceIdentity_key" ON "ExternalCompetitionAthlete"("tenantId", "federation", "sourceIdentity");
CREATE INDEX "ExternalCompetitionAthlete_tenantId_idx" ON "ExternalCompetitionAthlete"("tenantId");
CREATE UNIQUE INDEX "ExternalCompetitionRosterEntry_fixtureId_athleteId_key" ON "ExternalCompetitionRosterEntry"("fixtureId", "athleteId");
CREATE INDEX "ExternalCompetitionRosterEntry_fixtureId_clubId_idx" ON "ExternalCompetitionRosterEntry"("fixtureId", "clubId");
CREATE UNIQUE INDEX "ExternalMatchAssignment_fixtureId_userId_key" ON "ExternalMatchAssignment"("fixtureId", "userId");
CREATE INDEX "ExternalMatchAssignment_userId_status_idx" ON "ExternalMatchAssignment"("userId", "status");
CREATE UNIQUE INDEX "ExternalMatchEvaluation_fixtureId_athleteId_evaluatorUserId_key" ON "ExternalMatchEvaluation"("fixtureId", "athleteId", "evaluatorUserId");
CREATE INDEX "ExternalMatchEvaluation_athleteId_idx" ON "ExternalMatchEvaluation"("athleteId");

ALTER TABLE "ExternalCompetition" ADD CONSTRAINT "ExternalCompetition_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExternalCompetitionGroup" ADD CONSTRAINT "ExternalCompetitionGroup_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "ExternalCompetition"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExternalCompetitionClub" ADD CONSTRAINT "ExternalCompetitionClub_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "ExternalCompetition"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExternalCompetitionClub" ADD CONSTRAINT "ExternalCompetitionClub_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ExternalCompetitionGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ExternalCompetitionFixture" ADD CONSTRAINT "ExternalCompetitionFixture_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "ExternalCompetition"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExternalCompetitionFixture" ADD CONSTRAINT "ExternalCompetitionFixture_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ExternalCompetitionGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ExternalCompetitionFixture" ADD CONSTRAINT "ExternalCompetitionFixture_homeClubId_fkey" FOREIGN KEY ("homeClubId") REFERENCES "ExternalCompetitionClub"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ExternalCompetitionFixture" ADD CONSTRAINT "ExternalCompetitionFixture_awayClubId_fkey" FOREIGN KEY ("awayClubId") REFERENCES "ExternalCompetitionClub"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ExternalCompetitionAthlete" ADD CONSTRAINT "ExternalCompetitionAthlete_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExternalCompetitionRosterEntry" ADD CONSTRAINT "ExternalCompetitionRosterEntry_fixtureId_fkey" FOREIGN KEY ("fixtureId") REFERENCES "ExternalCompetitionFixture"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExternalCompetitionRosterEntry" ADD CONSTRAINT "ExternalCompetitionRosterEntry_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "ExternalCompetitionClub"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExternalCompetitionRosterEntry" ADD CONSTRAINT "ExternalCompetitionRosterEntry_athleteId_fkey" FOREIGN KEY ("athleteId") REFERENCES "ExternalCompetitionAthlete"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExternalMatchAssignment" ADD CONSTRAINT "ExternalMatchAssignment_fixtureId_fkey" FOREIGN KEY ("fixtureId") REFERENCES "ExternalCompetitionFixture"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExternalMatchAssignment" ADD CONSTRAINT "ExternalMatchAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExternalMatchEvaluation" ADD CONSTRAINT "ExternalMatchEvaluation_fixtureId_fkey" FOREIGN KEY ("fixtureId") REFERENCES "ExternalCompetitionFixture"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExternalMatchEvaluation" ADD CONSTRAINT "ExternalMatchEvaluation_athleteId_fkey" FOREIGN KEY ("athleteId") REFERENCES "ExternalCompetitionAthlete"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExternalMatchEvaluation" ADD CONSTRAINT "ExternalMatchEvaluation_evaluatorUserId_fkey" FOREIGN KEY ("evaluatorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
