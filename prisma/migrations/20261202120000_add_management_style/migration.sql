-- SCRUM-105 management style and SCRUM-62's elected manager on Household; targeted notices.
-- Generated with `prisma migrate diff` from the dev database (at the previous migration) to the schema.

-- CreateEnum
CREATE TYPE "ManagementStyle" AS ENUM ('owner', 'election', 'none');

-- AlterEnum


ALTER TYPE "HouseholdNoticeKind" ADD VALUE 'manager_changed';
ALTER TYPE "HouseholdNoticeKind" ADD VALUE 'manager_replaced';
ALTER TYPE "HouseholdNoticeKind" ADD VALUE 'manager_invited';
ALTER TYPE "HouseholdNoticeKind" ADD VALUE 'chore_reassigned_to_you';
ALTER TYPE "HouseholdNoticeKind" ADD VALUE 'chore_reassigned_away';
ALTER TYPE "HouseholdNoticeKind" ADD VALUE 'style_changed';
ALTER TYPE "HouseholdNoticeKind" ADD VALUE 'owner_changed';
ALTER TYPE "HouseholdNoticeKind" ADD VALUE 'owner_and_manager_changed';

-- AlterTable
ALTER TABLE "Household" ADD COLUMN     "managementStyle" "ManagementStyle" NOT NULL DEFAULT 'election',
ADD COLUMN     "managerId" TEXT;

-- AlterTable
ALTER TABLE "HouseholdNotice" ADD COLUMN     "actorId" TEXT,
ADD COLUMN     "choreName" TEXT,
ADD COLUMN     "recipientId" TEXT;

-- CreateIndex
CREATE INDEX "Household_managerId_idx" ON "Household"("managerId");

-- CreateIndex
CREATE INDEX "HouseholdNotice_recipientId_idx" ON "HouseholdNotice"("recipientId");

-- AddForeignKey
ALTER TABLE "Household" ADD CONSTRAINT "Household_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HouseholdNotice" ADD CONSTRAINT "HouseholdNotice_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

