ALTER TABLE "ExternalMatchEvaluation" ADD COLUMN IF NOT EXISTS "technicalNotes" TEXT;
ALTER TABLE "ExternalMatchEvaluation" ADD COLUMN IF NOT EXISTS "videoRef" TEXT;
ALTER TABLE "ExternalMatchEvaluation" ADD COLUMN IF NOT EXISTS "matchMinute" INTEGER;
ALTER TABLE "ExternalMatchEvaluation" ADD COLUMN IF NOT EXISTS "observations" JSONB;
ALTER TABLE "ExternalMatchEvaluation" ADD COLUMN IF NOT EXISTS "participation" TEXT;
ALTER TABLE "ExternalMatchEvaluation" ADD COLUMN IF NOT EXISTS "revisions" JSONB;
