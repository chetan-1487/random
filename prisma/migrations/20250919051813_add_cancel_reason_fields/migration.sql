-- CreateEnum
CREATE TYPE "SubscriptionCancelReason" AS ENUM ('USER_REQUESTED', 'PORTAL', 'BILLING_FAILURE', 'ADMIN', 'OTHER');

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "cancelMessage" TEXT,
ADD COLUMN     "cancelReason" "SubscriptionCancelReason",
ADD COLUMN     "canceledAt" TIMESTAMP(3);
