-- CreateTable
CREATE TABLE "PendingPlanChange" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "planKey" TEXT NOT NULL,
    "interval" "PlanInterval" NOT NULL,
    "currency" "PlanCurrency" NOT NULL,
    "effectiveAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PendingPlanChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PendingPlanChange_subscriptionId_key" ON "PendingPlanChange"("subscriptionId");

-- CreateIndex
CREATE INDEX "PendingPlanChange_effectiveAt_idx" ON "PendingPlanChange"("effectiveAt");

-- AddForeignKey
ALTER TABLE "PendingPlanChange" ADD CONSTRAINT "PendingPlanChange_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;
