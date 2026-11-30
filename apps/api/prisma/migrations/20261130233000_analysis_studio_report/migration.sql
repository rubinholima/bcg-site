-- Relatório da estação, destino das ações e observação da coleção.
-- Colunas novas e opcionais: eventos e sessões antigos permanecem válidos.
ALTER TABLE "AnalysisSession" ADD COLUMN IF NOT EXISTS "studioReport" JSONB;
ALTER TABLE "AnalysisEvent" ADD COLUMN IF NOT EXISTS "destX" DOUBLE PRECISION;
ALTER TABLE "AnalysisEvent" ADD COLUMN IF NOT EXISTS "destY" DOUBLE PRECISION;
ALTER TABLE "AnalysisClipCollection" ADD COLUMN IF NOT EXISTS "notes" TEXT;
