-- Camada de gestão financeira: saldo de abertura, extrato, conciliação e handoff de RH.
-- Não preenche valores financeiros.

ALTER TABLE "FinanceAccount"
  ADD COLUMN "openingBalance" DECIMAL(14,2),
  ADD COLUMN "openingBalanceDate" DATE,
  ADD COLUMN "openingBalanceSource" TEXT;

CREATE TABLE "FinanceBankStatementBatch" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "financeAccountId" TEXT NOT NULL,
  "sourceFormat" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "fileKey" TEXT NOT NULL,
  "fileHash" TEXT NOT NULL,
  "currency" TEXT NOT NULL,
  "rowCount" INTEGER NOT NULL DEFAULT 0,
  "validCount" INTEGER NOT NULL DEFAULT 0,
  "invalidCount" INTEGER NOT NULL DEFAULT 0,
  "duplicateCount" INTEGER NOT NULL DEFAULT 0,
  "openingBalance" DECIMAL(14,2),
  "closingBalance" DECIMAL(14,2),
  "balanceStatus" TEXT NOT NULL DEFAULT 'unavailable',
  "importedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceBankStatementBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceBankMovement" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "financeAccountId" TEXT NOT NULL,
  "sourceKey" TEXT NOT NULL,
  "externalId" TEXT,
  "fitId" TEXT,
  "softFingerprint" TEXT NOT NULL,
  "txnDate" DATE NOT NULL,
  "postingDate" DATE,
  "description" TEXT NOT NULL,
  "direction" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "currency" TEXT NOT NULL,
  "runningBalance" DECIMAL(14,2),
  "sourceRow" JSONB,
  "reviewStatus" TEXT NOT NULL DEFAULT 'clear',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceBankMovement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceBankReconciliation" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "movementId" TEXT NOT NULL,
  "settlementId" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'confirmed',
  "reason" TEXT,
  "confirmedByUserId" TEXT,
  "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reversedAt" TIMESTAMP(3),
  "reversedByUserId" TEXT,
  "reversalReason" TEXT,
  CONSTRAINT "FinanceBankReconciliation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceIntercompanyLink" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "counterpartyTenantId" TEXT NOT NULL,
  "sourceLancamentoId" TEXT NOT NULL,
  "counterpartyLancamentoId" TEXT NOT NULL,
  "verifiedByUserId" TEXT,
  "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "active" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "FinanceIntercompanyLink_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceRhHandoff" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "sourceModule" TEXT NOT NULL,
  "sourceType" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "sourceVersion" TEXT NOT NULL DEFAULT '1',
  "status" TEXT NOT NULL DEFAULT 'pending_review',
  "amount" DECIMAL(14,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'BRL',
  "competenceDate" DATE,
  "dueDate" DATE NOT NULL,
  "beneficiaryLabel" TEXT NOT NULL,
  "financeCategoryId" TEXT,
  "costCenterId" TEXT,
  "notes" TEXT,
  "returnReason" TEXT,
  "financeiroLancamentoId" TEXT,
  "submittedByUserId" TEXT,
  "reviewedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FinanceRhHandoff_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FinanceBankStatementBatch_tenantId_financeAccountId_createdAt_idx" ON "FinanceBankStatementBatch"("tenantId", "financeAccountId", "createdAt");
CREATE INDEX "FinanceBankStatementBatch_tenantId_fileHash_idx" ON "FinanceBankStatementBatch"("tenantId", "fileHash");
CREATE UNIQUE INDEX "FinanceBankMovement_tenantId_financeAccountId_sourceKey_key" ON "FinanceBankMovement"("tenantId", "financeAccountId", "sourceKey");
CREATE INDEX "FinanceBankMovement_tenantId_financeAccountId_txnDate_idx" ON "FinanceBankMovement"("tenantId", "financeAccountId", "txnDate");
CREATE INDEX "FinanceBankMovement_tenantId_softFingerprint_idx" ON "FinanceBankMovement"("tenantId", "softFingerprint");
CREATE INDEX "FinanceBankReconciliation_tenantId_movementId_status_idx" ON "FinanceBankReconciliation"("tenantId", "movementId", "status");
CREATE INDEX "FinanceBankReconciliation_tenantId_settlementId_status_idx" ON "FinanceBankReconciliation"("tenantId", "settlementId", "status");
CREATE UNIQUE INDEX "FinanceIntercompanyLink_tenantId_sourceLancamentoId_counterpartyLancamentoId_key" ON "FinanceIntercompanyLink"("tenantId", "sourceLancamentoId", "counterpartyLancamentoId");
CREATE INDEX "FinanceIntercompanyLink_tenantId_active_idx" ON "FinanceIntercompanyLink"("tenantId", "active");
CREATE UNIQUE INDEX "FinanceRhHandoff_tenantId_sourceModule_sourceType_sourceId_sourceVersion_key" ON "FinanceRhHandoff"("tenantId", "sourceModule", "sourceType", "sourceId", "sourceVersion");
CREATE INDEX "FinanceRhHandoff_tenantId_status_idx" ON "FinanceRhHandoff"("tenantId", "status");

ALTER TABLE "FinanceBankStatementBatch" ADD CONSTRAINT "FinanceBankStatementBatch_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinanceBankStatementBatch" ADD CONSTRAINT "FinanceBankStatementBatch_financeAccountId_fkey" FOREIGN KEY ("financeAccountId") REFERENCES "FinanceAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceBankMovement" ADD CONSTRAINT "FinanceBankMovement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinanceBankMovement" ADD CONSTRAINT "FinanceBankMovement_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "FinanceBankStatementBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceBankMovement" ADD CONSTRAINT "FinanceBankMovement_financeAccountId_fkey" FOREIGN KEY ("financeAccountId") REFERENCES "FinanceAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceBankReconciliation" ADD CONSTRAINT "FinanceBankReconciliation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinanceBankReconciliation" ADD CONSTRAINT "FinanceBankReconciliation_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "FinanceBankMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceBankReconciliation" ADD CONSTRAINT "FinanceBankReconciliation_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "FinanceSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceIntercompanyLink" ADD CONSTRAINT "FinanceIntercompanyLink_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinanceRhHandoff" ADD CONSTRAINT "FinanceRhHandoff_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
