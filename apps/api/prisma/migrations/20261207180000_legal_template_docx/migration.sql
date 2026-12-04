-- Modelos DOCX e proteção de contrato histórico. Não altera contratos existentes.

ALTER TABLE "AthleteContract" ADD COLUMN "adminNote" TEXT;
ALTER TABLE "AthleteContract" ADD COLUMN "historicalVerificationStatus" TEXT;
ALTER TABLE "AthleteContract" ADD COLUMN "provenance" TEXT;
ALTER TABLE "AthleteContract" ADD COLUMN "documentData" JSONB;

ALTER TABLE "AthleteLegalTemplate" ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'tenant';
ALTER TABLE "AthleteLegalTemplate" ADD COLUMN "clubModel" TEXT;
ALTER TABLE "AthleteLegalTemplate" ADD COLUMN "archivedAt" TIMESTAMP(3);

ALTER TABLE "AthleteLegalTemplateVersion" ADD COLUMN "mimeType" TEXT;
ALTER TABLE "AthleteLegalTemplateVersion" ADD COLUMN "originalFileName" TEXT;
ALTER TABLE "AthleteLegalTemplateVersion" ADD COLUMN "archivedAt" TIMESTAMP(3);
ALTER TABLE "AthleteLegalTemplateVersion" ADD COLUMN "reviewFlags" JSONB;
