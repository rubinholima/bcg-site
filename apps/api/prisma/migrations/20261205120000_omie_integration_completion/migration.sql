-- Catálogos, liquidações e checkpoints da leitura Omie.
-- Não altera espelhos, identidades externas nem lançamentos canônicos.

CREATE TABLE "FinanceOmieCatalogItem" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "resourceType" TEXT NOT NULL,
  "externalId" TEXT NOT NULL,
  "name" TEXT,
  "parentExternalId" TEXT,
  "classification" TEXT,
  "documentNumber" TEXT,
  "active" BOOLEAN,
  "maskedAccount" TEXT,
  "institution" TEXT,
  "accountType" TEXT,
  "currency" TEXT,
  "payload" JSONB NOT NULL,
  "lastSyncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FinanceOmieCatalogItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceOmieSettlementMirror" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "externalSettlementId" TEXT NOT NULL,
  "relatedTitleExternalId" TEXT,
  "settlementDate" DATE,
  "principal" DECIMAL(14,2),
  "paidAmount" DECIMAL(14,2),
  "interest" DECIMAL(14,2),
  "penalty" DECIMAL(14,2),
  "discount" DECIMAL(14,2),
  "accountExternalId" TEXT,
  "status" TEXT,
  "incomplete" BOOLEAN NOT NULL DEFAULT false,
  "payload" JSONB NOT NULL,
  "lastSyncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FinanceOmieSettlementMirror_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceOmieSyncCheckpoint" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "resourceType" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "nextPage" INTEGER,
  "totalPages" INTEGER,
  "totalRecords" INTEGER,
  "pagesProcessed" INTEGER NOT NULL DEFAULT 0,
  "recordsReceived" INTEGER NOT NULL DEFAULT 0,
  "recordsCreated" INTEGER NOT NULL DEFAULT 0,
  "recordsUpdated" INTEGER NOT NULL DEFAULT 0,
  "recordsUnchanged" INTEGER NOT NULL DEFAULT 0,
  "recordsRejected" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "dateFrom" DATE,
  "dateTo" DATE,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FinanceOmieSyncCheckpoint_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FinanceOmieCatalogItem_tenantId_resourceType_externalId_key" ON "FinanceOmieCatalogItem"("tenantId", "resourceType", "externalId");
CREATE INDEX "FinanceOmieCatalogItem_tenantId_resourceType_idx" ON "FinanceOmieCatalogItem"("tenantId", "resourceType");
CREATE UNIQUE INDEX "FinanceOmieSettlementMirror_tenantId_externalSettlementId_key" ON "FinanceOmieSettlementMirror"("tenantId", "externalSettlementId");
CREATE INDEX "FinanceOmieSettlementMirror_tenantId_relatedTitleExternalId_idx" ON "FinanceOmieSettlementMirror"("tenantId", "relatedTitleExternalId");
CREATE UNIQUE INDEX "FinanceOmieSyncCheckpoint_tenantId_resourceType_key" ON "FinanceOmieSyncCheckpoint"("tenantId", "resourceType");
CREATE INDEX "FinanceOmieSyncCheckpoint_tenantId_status_idx" ON "FinanceOmieSyncCheckpoint"("tenantId", "status");

ALTER TABLE "FinanceOmieCatalogItem" ADD CONSTRAINT "FinanceOmieCatalogItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinanceOmieSettlementMirror" ADD CONSTRAINT "FinanceOmieSettlementMirror_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinanceOmieSyncCheckpoint" ADD CONSTRAINT "FinanceOmieSyncCheckpoint_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
