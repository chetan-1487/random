-- AlterTable
ALTER TABLE "StripeEvent" ADD COLUMN     "created" TIMESTAMP(3),
ADD COLUMN     "error" TEXT,
ADD COLUMN     "processedAt" TIMESTAMP(3),
ADD COLUMN     "status" TEXT,
ADD COLUMN     "type" TEXT;

-- CreateIndex
CREATE INDEX "StripeEvent_created_idx" ON "StripeEvent"("created");

-- CreateIndex
CREATE INDEX "StripeEvent_status_idx" ON "StripeEvent"("status");
