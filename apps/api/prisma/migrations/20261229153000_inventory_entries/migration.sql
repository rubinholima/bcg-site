CREATE TABLE "InventoryEntry" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "requestKey" TEXT NOT NULL,
  "invoiceKey" TEXT,
  "origin" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "historical" BOOLEAN NOT NULL DEFAULT false,
  "receivedOn" DATE NOT NULL,
  "purchasedOn" DATE,
  "currency" TEXT NOT NULL DEFAULT 'BRL',
  "supplierId" TEXT,
  "departmentId" TEXT,
  "orderId" TEXT,
  "requisitionId" TEXT,
  "financeId" TEXT,
  "invoiceNumber" TEXT,
  "invoiceSeries" TEXT,
  "evidenceId" TEXT,
  "source" TEXT,
  "reason" TEXT,
  "operatorId" TEXT NOT NULL,
  "operatorName" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("departmentId") REFERENCES "InventoryDepartment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("orderId") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("requisitionId") REFERENCES "PurchaseRequisition"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("financeId") REFERENCES "FinanceiroLancamento"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InventoryEntry_financeId_key" ON "InventoryEntry"("financeId");
CREATE UNIQUE INDEX "InventoryEntry_tenantId_requestKey_key" ON "InventoryEntry"("tenantId","requestKey");
CREATE UNIQUE INDEX "InventoryEntry_tenantId_invoiceKey_key" ON "InventoryEntry"("tenantId","invoiceKey");
CREATE INDEX "InventoryEntry_tenantId_receivedOn_idx" ON "InventoryEntry"("tenantId","receivedOn");
CREATE INDEX "InventoryEntry_orderId_idx" ON "InventoryEntry"("orderId");
CREATE INDEX "InventoryEntry_requisitionId_idx" ON "InventoryEntry"("requisitionId");
ALTER TABLE "StockMovement"
  ADD COLUMN "entryId" TEXT REFERENCES "InventoryEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "entryItemId" TEXT,
  ADD COLUMN "entryUnit" TEXT;
CREATE INDEX "StockMovement_entryId_idx" ON "StockMovement"("entryId");
