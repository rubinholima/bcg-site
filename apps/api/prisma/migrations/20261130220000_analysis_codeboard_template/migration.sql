-- Quadro de análise reutilizável. Não altera eventos já gravados.
CREATE TABLE IF NOT EXISTS "AnalysisCodeboardTemplate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "ownerUserId" TEXT,
    "name" TEXT NOT NULL,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMP(3),
    "board" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AnalysisCodeboardTemplate_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AnalysisCodeboardTemplate_tenantId_ownerUserId_idx"
ON "AnalysisCodeboardTemplate"("tenantId", "ownerUserId");
