-- AlterTable
ALTER TABLE "MediaMeta" ADD COLUMN "tenantId" TEXT;

-- CreateIndex
CREATE INDEX "MediaMeta_tenantId_idx" ON "MediaMeta"("tenantId");