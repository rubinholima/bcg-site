-- Proteção do cadastro do atleta: inativação e lixeira.
-- Não altera status, vínculos nem registros já existentes.

ALTER TABLE "Player" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "Player" ADD COLUMN "deletedByUserId" TEXT;
ALTER TABLE "Player" ADD COLUMN "deletionReason" TEXT;
ALTER TABLE "Player" ADD COLUMN "statusBeforeDelete" TEXT;
ALTER TABLE "Player" ADD COLUMN "situationBeforeDelete" TEXT;
ALTER TABLE "Player" ADD COLUMN "inactivatedAt" TIMESTAMP(3);
ALTER TABLE "Player" ADD COLUMN "inactivationReason" TEXT;
ALTER TABLE "Player" ADD COLUMN "inactivatedByUserId" TEXT;
ALTER TABLE "Player" ADD COLUMN "situationBeforeInactivation" TEXT;

CREATE INDEX "Player_deletedAt_idx" ON "Player"("deletedAt");

CREATE TABLE "PlayerLifecycleAudit" (
    "id" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT,
    "previousStatus" TEXT,
    "resultingStatus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlayerLifecycleAudit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PlayerLifecycleAudit_playerId_createdAt_idx" ON "PlayerLifecycleAudit"("playerId", "createdAt");
CREATE INDEX "PlayerLifecycleAudit_tenantId_createdAt_idx" ON "PlayerLifecycleAudit"("tenantId", "createdAt");
CREATE INDEX "PlayerLifecycleAudit_userId_idx" ON "PlayerLifecycleAudit"("userId");

ALTER TABLE "PlayerLifecycleAudit"
  ADD CONSTRAINT "PlayerLifecycleAudit_playerId_fkey"
  FOREIGN KEY ("playerId") REFERENCES "Player"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
