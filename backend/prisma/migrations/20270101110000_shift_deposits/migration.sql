-- AlterTable
ALTER TABLE "StaffLedger" ADD COLUMN     "shiftId" UUID;

-- CreateIndex
CREATE INDEX "StaffLedger_shiftId_idx" ON "StaffLedger"("shiftId");

