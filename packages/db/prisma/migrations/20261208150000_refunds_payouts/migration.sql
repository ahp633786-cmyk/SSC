-- Refunds record the amount, Razorpay refund id and when it was processed.
ALTER TABLE "refund_requests" ADD COLUMN "amountPaise" INTEGER, ADD COLUMN "providerRefundId" TEXT, ADD COLUMN "processedAt" TIMESTAMPTZ;
-- Payouts: more than one payout per coach per day is allowed; record payment date and a note.
DROP INDEX IF EXISTS "coach_payouts_coachId_periodStart_key";
ALTER TABLE "coach_payouts" ADD COLUMN "paidAt" TIMESTAMPTZ, ADD COLUMN "note" TEXT;
CREATE INDEX "coach_payouts_coachId_createdAt_idx" ON "coach_payouts"("coachId", "createdAt");
