-- Role flows: approvals, cashier shifts, held bills, GRN, trips, staff khata, subscriptions, login log
-- AlterTable
ALTER TABLE "Delivery" ADD COLUMN     "acceptedAt" TIMESTAMP(3),
ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "cashMethod" TEXT,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'LOCAL',
ADD COLUMN     "loadedAt" TIMESTAMP(3),
ADD COLUMN     "packedAt" TIMESTAMP(3),
ADD COLUMN     "proof" TEXT,
ADD COLUMN     "returnLines" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "returnStatus" TEXT NOT NULL DEFAULT 'NONE',
ADD COLUMN     "slot" TEXT,
ADD COLUMN     "tripId" UUID,
ADD COLUMN     "weightKg" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "minPrice" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "weightKg" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "Purchase" ADD COLUMN     "billNo" TEXT,
ADD COLUMN     "sentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "printCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "shiftId" UUID;

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "settings" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "supportUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Transfer" ADD COLUMN     "shortage" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "failedLogins" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lockedUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "capacityKg" DOUBLE PRECISION,
ADD COLUMN     "pucUntil" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "LoginLog" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "tenantId" UUID,
    "login" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "reason" TEXT,
    "ip" TEXT,
    "device" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Approval" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "refId" TEXT,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "summary" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "requestedById" UUID,
    "requestedBy" TEXT,
    "decidedById" UUID,
    "decidedBy" TEXT,
    "reason" TEXT,
    "decidedAt" TIMESTAMP(3),
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Approval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shift" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "userName" TEXT NOT NULL,
    "counter" TEXT NOT NULL DEFAULT 'Counter 1',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "openingCash" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "openNote" TEXT,
    "expected" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "counted" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "diff" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "notes" JSONB NOT NULL DEFAULT '{}',
    "reason" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HeldBill" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HeldBill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Grn" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "purchaseId" UUID,
    "supplierId" UUID,
    "warehouseId" UUID NOT NULL,
    "supplierBillNo" TEXT,
    "vehicleNo" TEXT,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "lines" JSONB NOT NULL,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "debitNote" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "userId" UUID,
    "userName" TEXT,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Grn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Trip" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "driverId" UUID NOT NULL,
    "vehicleId" UUID,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "ewayBill" TEXT,
    "value" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "weightKg" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "startKm" DOUBLE PRECISION,
    "endKm" DOUBLE PRECISION,
    "fuel" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "expenses" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "cashCollected" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "cashExpected" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "cashDeposited" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "cashDiff" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "history" JSONB NOT NULL DEFAULT '[]',
    "startedAt" TIMESTAMP(3),
    "returnedAt" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Trip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffLedger" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL,
    "refId" TEXT,
    "byName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffLedger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "partyId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL DEFAULT 1,
    "deliveryBoyId" UUID,
    "route" TEXT,
    "prepaid" BOOLEAN NOT NULL DEFAULT false,
    "wallet" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "jarDeposit" INTEGER NOT NULL DEFAULT 0,
    "pauseFrom" TEXT,
    "pauseTo" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RouteDrop" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "date" TEXT NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "delivered" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "emptiesGiven" INTEGER NOT NULL DEFAULT 0,
    "emptiesBack" INTEGER NOT NULL DEFAULT 0,
    "amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "saleId" UUID,
    "userId" UUID,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RouteDrop_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LoginLog_createdAt_idx" ON "LoginLog"("createdAt");

-- CreateIndex
CREATE INDEX "LoginLog_userId_createdAt_idx" ON "LoginLog"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Approval_tenantId_status_createdAt_idx" ON "Approval"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Shift_tenantId_userId_status_idx" ON "Shift"("tenantId", "userId", "status");

-- CreateIndex
CREATE INDEX "HeldBill_tenantId_createdAt_idx" ON "HeldBill"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Grn_tenantId_createdAt_idx" ON "Grn"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Grn_tenantId_number_key" ON "Grn"("tenantId", "number");

-- CreateIndex
CREATE INDEX "Trip_tenantId_driverId_status_idx" ON "Trip"("tenantId", "driverId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Trip_tenantId_number_key" ON "Trip"("tenantId", "number");

-- CreateIndex
CREATE INDEX "StaffLedger_tenantId_userId_createdAt_idx" ON "StaffLedger"("tenantId", "userId", "createdAt");

-- CreateIndex
CREATE INDEX "Subscription_tenantId_createdAt_idx" ON "Subscription"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "RouteDrop_tenantId_date_idx" ON "RouteDrop"("tenantId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "RouteDrop_subscriptionId_date_key" ON "RouteDrop"("subscriptionId", "date");

-- CreateIndex
CREATE INDEX "Delivery_tenantId_driverId_status_idx" ON "Delivery"("tenantId", "driverId", "status");

-- AddForeignKey
ALTER TABLE "Approval" ADD CONSTRAINT "Approval_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HeldBill" ADD CONSTRAINT "HeldBill_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Grn" ADD CONSTRAINT "Grn_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffLedger" ADD CONSTRAINT "StaffLedger_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteDrop" ADD CONSTRAINT "RouteDrop_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- same as the other tables: nothing over Supabase's REST API
ALTER TABLE "LoginLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Approval" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Shift" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HeldBill" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Grn" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Trip" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StaffLedger" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Subscription" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RouteDrop" ENABLE ROW LEVEL SECURITY;
