-- CreateTable
CREATE TABLE "TenantDb" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "url" TEXT,
    "note" TEXT,
    "lastError" TEXT,
    "counts" JSONB,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activatedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TenantDb_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TenantDb_tenantId_key" ON "TenantDb"("tenantId");

ALTER TABLE "TenantDb" ENABLE ROW LEVEL SECURITY;
