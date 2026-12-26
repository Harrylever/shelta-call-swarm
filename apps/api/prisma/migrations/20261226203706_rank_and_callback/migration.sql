/*
  Warnings:

  - Added the required column `slotText` to the `Inspection` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "Inspection" ADD COLUMN     "slotText" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "rank" INTEGER,
ADD COLUMN     "rankReason" TEXT;
