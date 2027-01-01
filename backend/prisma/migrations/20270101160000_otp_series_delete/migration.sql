-- AlterTable
ALTER TABLE "Branch" ADD COLUMN     "billPrefix" TEXT;

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "deleteRequestedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "CreditOtp" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "partyId" UUID NOT NULL,
    "codeHash" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "tries" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CreditOtp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CreditOtp_tenantId_partyId_createdAt_idx" ON "CreditOtp"("tenantId", "partyId", "createdAt");

ALTER TABLE "CreditOtp" ENABLE ROW LEVEL SECURITY;
