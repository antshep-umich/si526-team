-- SCRUM-62 household manager election: who is open to nomination, and each member's vote.
-- Written by hand; checked with `prisma migrate diff` against the schema.

-- AlterTable
ALTER TABLE "Membership" ADD COLUMN     "managerVoteForId" TEXT,
ADD COLUMN     "openToNomination" BOOLEAN NOT NULL DEFAULT true;

-- CreateIndex
CREATE INDEX "Membership_managerVoteForId_idx" ON "Membership"("managerVoteForId");

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_managerVoteForId_fkey" FOREIGN KEY ("managerVoteForId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
