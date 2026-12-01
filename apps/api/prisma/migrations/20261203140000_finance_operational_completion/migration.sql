-- Centros de custo, rateio percentual, recorrência, baixa não caixa e eventos de cartão.
-- Não apaga histórico e não preenche valores financeiros.

ALTER TABLE "FinanceiroLancamento" ADD COLUMN "cardEventKind" TEXT;
ALTER TABLE "FinanceiroLancamento" ADD COLUMN "recurrenceTemplateId" TEXT;
ALTER TABLE "FinanceiroLancamento" ADD COLUMN "recurrenceOccurrenceId" TEXT;

CREATE UNIQUE INDEX "FinanceiroLancamento_recurrenceOccurrenceId_key" ON "FinanceiroLancamento"("recurrenceOccurrenceId");

ALTER TABLE "FinanceSettlement" ADD COLUMN "settlementKind" TEXT NOT NULL DEFAULT 'monetary';
ALTER TABLE "FinanceSettlement" ADD COLUMN "nonCashType" TEXT;
ALTER TABLE "FinanceSettlement" ADD COLUMN "reversedAt" TIMESTAMP(3);
ALTER TABLE "FinanceSettlement" ADD COLUMN "reversedByUserId" TEXT;
ALTER TABLE "FinanceSettlement" ADD COLUMN "reversalReason" TEXT;
ALTER TABLE "FinanceSettlement" ALTER COLUMN "actualFinanceAccountId" DROP NOT NULL;

ALTER TABLE "FinanceAllocationLine" ADD COLUMN "costCenterId" TEXT;
ALTER TABLE "FinanceAllocationLine" ADD COLUMN "departmentId" TEXT;
ALTER TABLE "FinanceAllocationLine" ADD COLUMN "projectLabel" TEXT;
ALTER TABLE "FinanceAllocationLine" ADD COLUMN "footballCategory" TEXT;
ALTER TABLE "FinanceAllocationLine" ADD COLUMN "allocationMode" TEXT NOT NULL DEFAULT 'amount';
ALTER TABLE "FinanceAllocationLine" ADD COLUMN "percent" DECIMAL(8,4);

CREATE INDEX "FinanceAllocationLine_costCenterId_idx" ON "FinanceAllocationLine"("costCenterId");

ALTER TABLE "FinanceCardStatementItem" ADD COLUMN "itemKind" TEXT NOT NULL DEFAULT 'purchase';

CREATE TABLE "FinanceCostCenter" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "parentId" TEXT,
    "departmentId" TEXT,
    "footballCategory" TEXT,
    "projectLabel" TEXT,
    "legalEntityLabel" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FinanceCostCenter_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FinanceCostCenter_tenantId_code_key" ON "FinanceCostCenter"("tenantId", "code");
CREATE INDEX "FinanceCostCenter_tenantId_active_idx" ON "FinanceCostCenter"("tenantId", "active");
CREATE INDEX "FinanceCostCenter_tenantId_parentId_idx" ON "FinanceCostCenter"("tenantId", "parentId");
CREATE INDEX "FinanceCostCenter_departmentId_idx" ON "FinanceCostCenter"("departmentId");

CREATE TABLE "FinanceRecurrenceTemplate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "supplierId" TEXT,
    "customerId" TEXT,
    "financeCategoryId" TEXT,
    "costCenterId" TEXT,
    "financeAccountId" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "frequency" TEXT NOT NULL,
    "anchorDay" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "nextOccurrenceDate" DATE,
    "notes" TEXT,
    "allocationJson" JSONB,
    "createdByUserId" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FinanceRecurrenceTemplate_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FinanceRecurrenceTemplate_tenantId_status_idx" ON "FinanceRecurrenceTemplate"("tenantId", "status");
CREATE INDEX "FinanceRecurrenceTemplate_tenantId_nextOccurrenceDate_idx" ON "FinanceRecurrenceTemplate"("tenantId", "nextOccurrenceDate");

CREATE TABLE "FinanceRecurrenceOccurrence" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "occurrenceKey" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "financeiroLancamentoId" TEXT,
    "generatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FinanceRecurrenceOccurrence_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FinanceRecurrenceOccurrence_tenantId_occurrenceKey_key" ON "FinanceRecurrenceOccurrence"("tenantId", "occurrenceKey");
CREATE INDEX "FinanceRecurrenceOccurrence_templateId_idx" ON "FinanceRecurrenceOccurrence"("templateId");

ALTER TABLE "FinanceCostCenter" ADD CONSTRAINT "FinanceCostCenter_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinanceCostCenter" ADD CONSTRAINT "FinanceCostCenter_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "FinanceCostCenter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceCostCenter" ADD CONSTRAINT "FinanceCostCenter_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "FinanceRecurrenceTemplate" ADD CONSTRAINT "FinanceRecurrenceTemplate_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinanceRecurrenceTemplate" ADD CONSTRAINT "FinanceRecurrenceTemplate_costCenterId_fkey" FOREIGN KEY ("costCenterId") REFERENCES "FinanceCostCenter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "FinanceRecurrenceOccurrence" ADD CONSTRAINT "FinanceRecurrenceOccurrence_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinanceRecurrenceOccurrence" ADD CONSTRAINT "FinanceRecurrenceOccurrence_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "FinanceRecurrenceTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceAllocationLine" ADD CONSTRAINT "FinanceAllocationLine_costCenterId_fkey" FOREIGN KEY ("costCenterId") REFERENCES "FinanceCostCenter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
