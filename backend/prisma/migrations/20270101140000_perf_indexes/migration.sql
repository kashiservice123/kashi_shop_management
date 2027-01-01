-- CreateIndex
CREATE INDEX "Master_tenantId_kind_idx" ON "Master"("tenantId", "kind");

-- CreateIndex
CREATE INDEX "Payment_tenantId_partyId_idx" ON "Payment"("tenantId", "partyId");

-- CreateIndex
CREATE INDEX "Sale_tenantId_partyId_idx" ON "Sale"("tenantId", "partyId");

