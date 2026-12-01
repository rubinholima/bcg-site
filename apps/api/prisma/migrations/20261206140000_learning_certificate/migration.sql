-- Certificado interno de cursos e tentativas de exercício. Não altera matrículas existentes.

CREATE TABLE "LearningCertificate" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "certificateNumber" TEXT NOT NULL,
    "verificationToken" TEXT NOT NULL,
    "learnerName" TEXT NOT NULL,
    "courseTitle" TEXT NOT NULL,
    "workloadMinutes" INTEGER NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedReason" TEXT,
    CONSTRAINT "LearningCertificate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LearningCertificate_enrollmentId_key" ON "LearningCertificate"("enrollmentId");
CREATE UNIQUE INDEX "LearningCertificate_certificateNumber_key" ON "LearningCertificate"("certificateNumber");
CREATE UNIQUE INDEX "LearningCertificate_verificationToken_key" ON "LearningCertificate"("verificationToken");
CREATE INDEX "LearningCertificate_userId_idx" ON "LearningCertificate"("userId");

ALTER TABLE "LearningCertificate"
ADD CONSTRAINT "LearningCertificate_enrollmentId_fkey"
FOREIGN KEY ("enrollmentId") REFERENCES "LearningEnrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LearningCertificate"
ADD CONSTRAINT "LearningCertificate_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "LearningExerciseAttempt" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "exerciseKey" TEXT NOT NULL,
    "correct" BOOLEAN NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LearningExerciseAttempt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LearningExerciseAttempt_enrollmentId_lessonId_idx" ON "LearningExerciseAttempt"("enrollmentId", "lessonId");

ALTER TABLE "LearningExerciseAttempt"
ADD CONSTRAINT "LearningExerciseAttempt_enrollmentId_fkey"
FOREIGN KEY ("enrollmentId") REFERENCES "LearningEnrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
