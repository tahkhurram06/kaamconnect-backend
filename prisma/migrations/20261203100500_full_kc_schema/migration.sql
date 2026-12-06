/*
  Warnings:

  - The values [pending,accepted,in_progress,completed,cancelled] on the enum `BookingStatus` will be removed. If these variants are still used in the database, this will fail.
  - You are about to drop the column `destination` on the `Booking` table. All the data in the column will be lost.
  - You are about to drop the column `estimatedPrice` on the `Booking` table. All the data in the column will be lost.
  - You are about to drop the column `pickupLocation` on the `Booking` table. All the data in the column will be lost.
  - You are about to drop the column `vehicleType` on the `Booking` table. All the data in the column will be lost.
  - You are about to drop the column `workerId` on the `Booking` table. All the data in the column will be lost.
  - You are about to drop the column `workersRequired` on the `Booking` table. All the data in the column will be lost.
  - You are about to drop the column `password` on the `User` table. All the data in the column will be lost.
  - You are about to drop the `WorkerProfile` table. If the table is not empty, all the data it contains will be lost.
  - Added the required column `dropoff` to the `Booking` table without a default value. This is not possible if the table is not empty.
  - Added the required column `pickup` to the `Booking` table without a default value. This is not possible if the table is not empty.
  - Added the required column `passwordHash` to the `User` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "ItemStage" AS ENUM ('Not_Packed', 'Packed', 'Loaded', 'Delivered');

-- CreateEnum
CREATE TYPE "DamageStatus" AS ENUM ('Reported', 'Under_Review', 'Resolved', 'Rejected');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('Not_Submitted', 'Pending_Review', 'Verified', 'Rejected');

-- CreateEnum
CREATE TYPE "ComplaintStatus" AS ENUM ('Open', 'In_Review', 'Resolved');

-- AlterEnum
BEGIN;
CREATE TYPE "BookingStatus_new" AS ENUM ('Pending', 'Confirmed', 'Assigned', 'In_Progress', 'Completed', 'Cancelled');
ALTER TABLE "public"."Booking" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Booking" ALTER COLUMN "status" TYPE "BookingStatus_new" USING ("status"::text::"BookingStatus_new");
ALTER TYPE "BookingStatus" RENAME TO "BookingStatus_old";
ALTER TYPE "BookingStatus_new" RENAME TO "BookingStatus";
DROP TYPE "public"."BookingStatus_old";
ALTER TABLE "Booking" ALTER COLUMN "status" SET DEFAULT 'Pending';
COMMIT;

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'driver';

-- DropForeignKey
ALTER TABLE "public"."Booking" DROP CONSTRAINT "Booking_workerId_fkey";

-- DropForeignKey
ALTER TABLE "public"."WorkerProfile" DROP CONSTRAINT "WorkerProfile_userId_fkey";

-- AlterTable
ALTER TABLE "Booking" DROP COLUMN "destination",
DROP COLUMN "estimatedPrice",
DROP COLUMN "pickupLocation",
DROP COLUMN "vehicleType",
DROP COLUMN "workerId",
DROP COLUMN "workersRequired",
ADD COLUMN     "distanceKm" DOUBLE PRECISION,
ADD COLUMN     "driverId" TEXT,
ADD COLUMN     "dropFloor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "dropoff" TEXT NOT NULL,
ADD COLUMN     "estimateFee" DOUBLE PRECISION,
ADD COLUMN     "estimateSubtotal" DOUBLE PRECISION,
ADD COLUMN     "estimateTotal" DOUBLE PRECISION,
ADD COLUMN     "femaleOnly" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "houseSize" TEXT,
ADD COLUMN     "pickup" TEXT NOT NULL,
ADD COLUMN     "pickupFloor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "reviewed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "servicesIds" TEXT[],
ADD COLUMN     "time" TEXT,
ADD COLUMN     "vehicle" TEXT,
ADD COLUMN     "workersNeeded" INTEGER NOT NULL DEFAULT 1,
ALTER COLUMN "status" SET DEFAULT 'Pending';

-- AlterTable
ALTER TABLE "User" DROP COLUMN "password",
ADD COLUMN     "address" TEXT,
ADD COLUMN     "available" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "blocked" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "gender" TEXT,
ADD COLUMN     "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "passwordHash" TEXT NOT NULL,
ADD COLUMN     "vehicleCapacity" TEXT,
ADD COLUMN     "vehicleReg" TEXT,
ADD COLUMN     "vehicleType" TEXT;

-- DropTable
DROP TABLE "public"."WorkerProfile";

-- DropEnum
DROP TYPE "public"."VehicleType";

-- CreateTable
CREATE TABLE "SavedAddress" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "address" TEXT NOT NULL,

    CONSTRAINT "SavedAddress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Verification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "VerificationStatus" NOT NULL DEFAULT 'Not_Submitted',
    "submittedAt" TIMESTAMP(3),
    "note" TEXT,
    "fullName" TEXT,
    "cnic" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "licence" TEXT,
    "vehicleReg" TEXT,
    "vehicleType" TEXT,
    "selfie" TEXT,
    "cnicFront" TEXT,
    "cnicBack" TEXT,
    "vehiclePhotos" TEXT[],

    CONSTRAINT "Verification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryLine" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "fragile" BOOLEAN NOT NULL DEFAULT false,
    "units" TEXT,
    "boxes" INTEGER,

    CONSTRAINT "InventoryLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingWorker" (
    "bookingId" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,

    CONSTRAINT "BookingWorker_pkey" PRIMARY KEY ("bookingId","workerId")
);

-- CreateTable
CREATE TABLE "BookingDecline" (
    "bookingId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "BookingDecline_pkey" PRIMARY KEY ("bookingId","userId")
);

-- CreateTable
CREATE TABLE "Item" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "fragile" BOOLEAN NOT NULL DEFAULT false,
    "stage" "ItemStage" NOT NULL DEFAULT 'Not_Packed',
    "damageStatus" "DamageStatus",
    "damageNote" TEXT,
    "damageBefore" TEXT,
    "damageAfter" TEXT,
    "damageReportedAt" TIMESTAMP(3),

    CONSTRAINT "Item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Review" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "fromName" TEXT NOT NULL,
    "stars" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Review_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Complaint" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bookingId" TEXT,
    "subject" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" "ComplaintStatus" NOT NULL DEFAULT 'Open',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Complaint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Message" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Service" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "desc" TEXT,

    CONSTRAINT "Service_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "platformFeePct" DOUBLE PRECISION NOT NULL DEFAULT 8,
    "perKm" DOUBLE PRECISION NOT NULL DEFAULT 120,

    CONSTRAINT "Settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Verification_userId_key" ON "Verification"("userId");

-- AddForeignKey
ALTER TABLE "SavedAddress" ADD CONSTRAINT "SavedAddress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Verification" ADD CONSTRAINT "Verification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryLine" ADD CONSTRAINT "InventoryLine_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingWorker" ADD CONSTRAINT "BookingWorker_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingWorker" ADD CONSTRAINT "BookingWorker_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingDecline" ADD CONSTRAINT "BookingDecline_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingDecline" ADD CONSTRAINT "BookingDecline_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_toId_fkey" FOREIGN KEY ("toId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Complaint" ADD CONSTRAINT "Complaint_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
