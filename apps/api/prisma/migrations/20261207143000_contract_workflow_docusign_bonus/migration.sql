-- Fluxo contratual, modelos aprovados e bônus. Não altera contratos existentes.

ALTER TABLE "AthleteContract" ADD COLUMN "negotiationGroupId" TEXT;
ALTER TABLE "AthleteContract" ADD COLUMN "instrumentKind" TEXT;
ALTER TABLE "AthleteContract" ADD COLUMN "workflowStage" TEXT;
ALTER TABLE "AthleteContract" ADD COLUMN "validityStatus" TEXT;
ALTER TABLE "AthleteContract" ADD COLUMN "federalRegistrationStatus" TEXT;
ALTER TABLE "AthleteContract" ADD COLUMN "documentHash" TEXT;
ALTER TABLE "AthleteContract" ADD COLUMN "termsFrozenAt" TIMESTAMP(3);
ALTER TABLE "AthleteContract" ADD COLUMN "termsSnapshot" JSONB;
ALTER TABLE "AthleteContract" ADD COLUMN "templateVersionId" TEXT;
ALTER TABLE "AthleteContract" ADD COLUMN "parentContractId" TEXT;
ALTER TABLE "AthleteContract" ADD COLUMN "signedDocumentKey" TEXT;
ALTER TABLE "AthleteContract" ADD COLUMN "legalObligationApprovedAt" TIMESTAMP(3);
ALTER TABLE "AthleteContract" ADD COLUMN "financeObligationApprovedAt" TIMESTAMP(3);

CREATE INDEX "AthleteContract_negotiationGroupId_idx" ON "AthleteContract"("negotiationGroupId");
CREATE INDEX "AthleteContract_parentContractId_idx" ON "AthleteContract"("parentContractId");

ALTER TABLE "AthleteContract"
  ADD CONSTRAINT "AthleteContract_parentContractId_fkey"
  FOREIGN KEY ("parentContractId") REFERENCES "AthleteContract"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "AthleteLegalTemplate" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "instrumentKind" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "approvalStatus" TEXT NOT NULL DEFAULT 'draft',
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AthleteLegalTemplate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AthleteLegalTemplateVersion" (
  "id" TEXT NOT NULL,
  "templateId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "fileKey" TEXT,
  "variableFields" JSONB,
  "signatureRoles" JSONB,
  "approvedAt" TIMESTAMP(3),
  "approvedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AthleteLegalTemplateVersion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AthleteLegalTemplateVersion_templateId_version_key" ON "AthleteLegalTemplateVersion"("templateId", "version");
CREATE INDEX "AthleteLegalTemplate_tenantId_instrumentKind_idx" ON "AthleteLegalTemplate"("tenantId", "instrumentKind");
CREATE INDEX "AthleteLegalTemplate_tenantId_approvalStatus_idx" ON "AthleteLegalTemplate"("tenantId", "approvalStatus");

ALTER TABLE "AthleteLegalTemplate"
  ADD CONSTRAINT "AthleteLegalTemplate_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AthleteLegalTemplateVersion"
  ADD CONSTRAINT "AthleteLegalTemplateVersion_templateId_fkey"
  FOREIGN KEY ("templateId") REFERENCES "AthleteLegalTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AthleteContract"
  ADD CONSTRAINT "AthleteContract_templateVersionId_fkey"
  FOREIGN KEY ("templateVersionId") REFERENCES "AthleteLegalTemplateVersion"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "AthleteContractBonusRule" (
  "id" TEXT NOT NULL,
  "contractId" TEXT NOT NULL,
  "metric" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'BRL',
  "competitionLabel" TEXT,
  "periodStart" DATE,
  "periodEnd" DATE,
  "triggerCondition" TEXT,
  "evidenceRequirement" TEXT,
  "paymentDeadlineDays" INTEGER NOT NULL DEFAULT 30,
  "capAmount" DECIMAL(14,2),
  "exclusions" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AthleteContractBonusRule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AthleteContractBonusAccrual" (
  "id" TEXT NOT NULL,
  "contractId" TEXT NOT NULL,
  "ruleId" TEXT NOT NULL,
  "playerId" TEXT NOT NULL,
  "eventKey" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'BRL',
  "dueDate" DATE NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending_validation',
  "evidenceKind" TEXT NOT NULL,
  "evidenceRef" TEXT,
  "financeLinkId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AthleteContractBonusAccrual_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AthleteContractBonusAccrual_ruleId_eventKey_key" ON "AthleteContractBonusAccrual"("ruleId", "eventKey");
CREATE INDEX "AthleteContractBonusRule_contractId_metric_idx" ON "AthleteContractBonusRule"("contractId", "metric");
CREATE INDEX "AthleteContractBonusAccrual_contractId_playerId_idx" ON "AthleteContractBonusAccrual"("contractId", "playerId");

ALTER TABLE "AthleteContractBonusRule"
  ADD CONSTRAINT "AthleteContractBonusRule_contractId_fkey"
  FOREIGN KEY ("contractId") REFERENCES "AthleteContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AthleteContractBonusAccrual"
  ADD CONSTRAINT "AthleteContractBonusAccrual_contractId_fkey"
  FOREIGN KEY ("contractId") REFERENCES "AthleteContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AthleteContractBonusAccrual"
  ADD CONSTRAINT "AthleteContractBonusAccrual_ruleId_fkey"
  FOREIGN KEY ("ruleId") REFERENCES "AthleteContractBonusRule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ContractSignatureEvent" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "envelopeId" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "status" TEXT,
  "payloadHash" TEXT NOT NULL,
  "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ContractSignatureEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ContractSignatureEvent_provider_eventId_key" ON "ContractSignatureEvent"("provider", "eventId");
CREATE INDEX "ContractSignatureEvent_envelopeId_idx" ON "ContractSignatureEvent"("envelopeId");
