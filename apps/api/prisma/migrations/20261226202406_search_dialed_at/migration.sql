-- DropIndex
DROP INDEX "SearchRequest_studentId_createdAt_idx";

-- AlterTable
ALTER TABLE "SearchRequest" ADD COLUMN     "dialedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "SearchRequest_dialedAt_idx" ON "SearchRequest"("dialedAt");

-- CreateIndex
CREATE INDEX "SearchRequest_studentId_dialedAt_idx" ON "SearchRequest"("studentId", "dialedAt");
