CREATE TABLE IF NOT EXISTS "TalentMonitor" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "athleteId" TEXT NOT NULL,
  "prospectId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'active',
  "stage" TEXT NOT NULL DEFAULT 'identificado',
  "priority" TEXT NOT NULL DEFAULT 'media',
  "coordinatorUserId" TEXT,
  "evaluatorUserId" TEXT,
  "notes" TEXT,
  "nextAction" TEXT,
  "nextReviewAt" TIMESTAMP(3),
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closeReason" TEXT,
  "history" JSONB,
  "handoffAt" TIMESTAMP(3),
  "handoffByUserId" TEXT,
  "handoffTenantId" TEXT,
  "handoffCategory" TEXT,
  "legalStatus" TEXT NOT NULL DEFAULT 'pendente',
  "eligibilityStatus" TEXT NOT NULL DEFAULT 'pendente',
  "existingRepresentation" TEXT NOT NULL DEFAULT 'nao_verificado',
  "guardianAuthorization" TEXT NOT NULL DEFAULT 'desconhecido',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TalentMonitor_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "TalentMonitor_tenantId_athleteId_key" ON "TalentMonitor"("tenantId", "athleteId");
CREATE INDEX IF NOT EXISTS "TalentMonitor_tenantId_stage_idx" ON "TalentMonitor"("tenantId", "stage");

ALTER TABLE "TalentMonitor" ADD CONSTRAINT "TalentMonitor_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TalentMonitor" ADD CONSTRAINT "TalentMonitor_athleteId_fkey" FOREIGN KEY ("athleteId") REFERENCES "ExternalCompetitionAthlete"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "TalentInterest" (
  "id" TEXT NOT NULL,
  "monitorId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "targetTenantId" TEXT,
  "targetCategory" TEXT,
  "targetPosition" TEXT,
  "justification" TEXT,
  "priority" TEXT NOT NULL DEFAULT 'media',
  "coordinatorUserId" TEXT,
  "nextAction" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TalentInterest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "TalentInterest_monitorId_kind_key" ON "TalentInterest"("monitorId", "kind");
ALTER TABLE "TalentInterest" ADD CONSTRAINT "TalentInterest_monitorId_fkey" FOREIGN KEY ("monitorId") REFERENCES "TalentMonitor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "TalentTask" (
  "id" TEXT NOT NULL,
  "monitorId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "assigneeUserId" TEXT,
  "deadlineAt" TIMESTAMP(3),
  "priority" TEXT NOT NULL DEFAULT 'media',
  "status" TEXT NOT NULL DEFAULT 'aberta',
  "notes" TEXT,
  "history" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TalentTask_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "TalentTask_monitorId_status_idx" ON "TalentTask"("monitorId", "status");
ALTER TABLE "TalentTask" ADD CONSTRAINT "TalentTask_monitorId_fkey" FOREIGN KEY ("monitorId") REFERENCES "TalentMonitor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ExternalMatchAssignment" ADD COLUMN IF NOT EXISTS "targetAthleteId" TEXT;
ALTER TABLE "ExternalMatchAssignment" ADD COLUMN IF NOT EXISTS "objectives" TEXT;
CREATE INDEX IF NOT EXISTS "ExternalMatchAssignment_targetAthleteId_idx" ON "ExternalMatchAssignment"("targetAthleteId");
ALTER TABLE "ExternalMatchAssignment" ADD CONSTRAINT "ExternalMatchAssignment_targetAthleteId_fkey" FOREIGN KEY ("targetAthleteId") REFERENCES "ExternalCompetitionAthlete"("id") ON DELETE SET NULL ON UPDATE CASCADE;
