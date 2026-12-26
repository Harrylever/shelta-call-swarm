-- CreateEnum
CREATE TYPE "SearchStatus" AS ENUM ('INTAKE', 'DIALING', 'NEGOTIATING', 'RANKING', 'CALLING_BACK', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "CallLegKind" AS ENUM ('STUDENT_INTAKE', 'LANDLORD', 'STUDENT_CALLBACK');

-- CreateEnum
CREATE TYPE "CallLegStatus" AS ENUM ('QUEUED', 'RINGING', 'IN_PROGRESS', 'VOICEMAIL', 'NO_ANSWER', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "Speaker" AS ENUM ('AGENT', 'STUDENT', 'LANDLORD');

-- CreateEnum
CREATE TYPE "InspectionStatus" AS ENUM ('REQUESTED', 'CONFIRMED', 'CANCELLED');

-- CreateTable
CREATE TABLE "Student" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "name" TEXT,
    "consentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Student_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SearchRequest" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "area" TEXT,
    "roomType" TEXT,
    "budgetMaxNgn" INTEGER,
    "moveInBy" DATE,
    "status" "SearchStatus" NOT NULL DEFAULT 'INTAKE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SearchRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Landlord" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "isSimulated" BOOLEAN NOT NULL DEFAULT false,
    "personaKey" TEXT,
    "aiCallConsentAt" TIMESTAMP(3),
    "optedOutAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Landlord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Listing" (
    "id" TEXT NOT NULL,
    "landlordId" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "roomType" TEXT NOT NULL,
    "askingPriceNgn" INTEGER,
    "sheltaListingId" TEXT,

    CONSTRAINT "Listing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallLeg" (
    "id" TEXT NOT NULL,
    "searchRequestId" TEXT NOT NULL,
    "landlordId" TEXT,
    "kind" "CallLegKind" NOT NULL,
    "twilioCallSid" TEXT,
    "status" "CallLegStatus" NOT NULL DEFAULT 'QUEUED',
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "medianLatencyMs" INTEGER,

    CONSTRAINT "CallLeg_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Utterance" (
    "id" TEXT NOT NULL,
    "callLegId" TEXT NOT NULL,
    "speaker" "Speaker" NOT NULL,
    "text" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "interrupted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Utterance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Offer" (
    "id" TEXT NOT NULL,
    "callLegId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "vacant" BOOLEAN,
    "askingPriceNgn" INTEGER,
    "finalPriceNgn" INTEGER,
    "moveInDate" DATE,
    "conditions" TEXT[],
    "inspectionSlots" JSONB NOT NULL DEFAULT '[]',
    "confidence" DOUBLE PRECISION,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Offer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Inspection" (
    "id" TEXT NOT NULL,
    "searchRequestId" TEXT NOT NULL,
    "offerId" TEXT NOT NULL,
    "slotAt" TIMESTAMP(3),
    "status" "InspectionStatus" NOT NULL DEFAULT 'REQUESTED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Inspection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Student_phone_key" ON "Student"("phone");

-- CreateIndex
CREATE INDEX "SearchRequest_studentId_createdAt_idx" ON "SearchRequest"("studentId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Landlord_phone_key" ON "Landlord"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "Landlord_personaKey_key" ON "Landlord"("personaKey");

-- CreateIndex
CREATE INDEX "Listing_landlordId_idx" ON "Listing"("landlordId");

-- CreateIndex
CREATE INDEX "Listing_area_roomType_idx" ON "Listing"("area", "roomType");

-- CreateIndex
CREATE UNIQUE INDEX "CallLeg_twilioCallSid_key" ON "CallLeg"("twilioCallSid");

-- CreateIndex
CREATE UNIQUE INDEX "CallLeg_searchRequestId_landlordId_key" ON "CallLeg"("searchRequestId", "landlordId");

-- CreateIndex
CREATE INDEX "Utterance_callLegId_at_idx" ON "Utterance"("callLegId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "Offer_callLegId_key" ON "Offer"("callLegId");

-- CreateIndex
CREATE INDEX "Offer_listingId_idx" ON "Offer"("listingId");

-- CreateIndex
CREATE INDEX "Inspection_searchRequestId_idx" ON "Inspection"("searchRequestId");

-- CreateIndex
CREATE INDEX "Inspection_offerId_idx" ON "Inspection"("offerId");

-- AddForeignKey
ALTER TABLE "SearchRequest" ADD CONSTRAINT "SearchRequest_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_landlordId_fkey" FOREIGN KEY ("landlordId") REFERENCES "Landlord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallLeg" ADD CONSTRAINT "CallLeg_searchRequestId_fkey" FOREIGN KEY ("searchRequestId") REFERENCES "SearchRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallLeg" ADD CONSTRAINT "CallLeg_landlordId_fkey" FOREIGN KEY ("landlordId") REFERENCES "Landlord"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Utterance" ADD CONSTRAINT "Utterance_callLegId_fkey" FOREIGN KEY ("callLegId") REFERENCES "CallLeg"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_callLegId_fkey" FOREIGN KEY ("callLegId") REFERENCES "CallLeg"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Inspection" ADD CONSTRAINT "Inspection_searchRequestId_fkey" FOREIGN KEY ("searchRequestId") REFERENCES "SearchRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Inspection" ADD CONSTRAINT "Inspection_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
