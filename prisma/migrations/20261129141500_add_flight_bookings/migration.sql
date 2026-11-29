-- CreateTable
CREATE TABLE "flight_bookings" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "duffelOrderId" TEXT NOT NULL,
    "bookingReference" TEXT NOT NULL,
    "airlineName" TEXT,
    "origin" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "departureAt" TIMESTAMP(3) NOT NULL,
    "arrivingAt" TIMESTAMP(3) NOT NULL,
    "passengerCount" INTEGER NOT NULL,
    "totalAmount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "flight_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "flight_bookings_duffelOrderId_key" ON "flight_bookings"("duffelOrderId");

-- CreateIndex
CREATE INDEX "flight_bookings_userId_idx" ON "flight_bookings"("userId");

-- CreateIndex
CREATE INDEX "flight_bookings_createdAt_idx" ON "flight_bookings"("createdAt");

-- AddForeignKey
ALTER TABLE "flight_bookings" ADD CONSTRAINT "flight_bookings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
