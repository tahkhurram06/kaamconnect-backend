-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "driverLat" DOUBLE PRECISION,
ADD COLUMN     "driverLng" DOUBLE PRECISION,
ADD COLUMN     "driverLocationAt" TIMESTAMP(3);
