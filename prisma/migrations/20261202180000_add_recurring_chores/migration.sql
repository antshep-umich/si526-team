-- SCRUM-104 recurring chores: how often a chore repeats, and which chore's completion created it.
-- Generated with `prisma migrate diff` from the dev database (at the previous migration) to the schema.

-- CreateEnum
CREATE TYPE "RepeatInterval" AS ENUM ('daily', 'weekly', 'biweekly', 'monthly');

-- AlterTable
ALTER TABLE "Chore" ADD COLUMN     "recurredFromId" UUID,
ADD COLUMN     "repeat" "RepeatInterval";

-- CreateIndex
CREATE UNIQUE INDEX "Chore_recurredFromId_key" ON "Chore"("recurredFromId");

-- AddForeignKey
ALTER TABLE "Chore" ADD CONSTRAINT "Chore_recurredFromId_fkey" FOREIGN KEY ("recurredFromId") REFERENCES "Chore"("id") ON DELETE SET NULL ON UPDATE CASCADE;

