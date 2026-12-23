-- D2: when the server received each order (existing rows: when this migration ran).
ALTER TABLE "Order" ADD COLUMN "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- D2: the fixed record of a closed business day.
CREATE TABLE "DayClose" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "dayLabel" TEXT NOT NULL,
    "dayStart" TIMESTAMP(3) NOT NULL,
    "dayEnd" TIMESTAMP(3) NOT NULL,
    "closedById" TEXT NOT NULL,
    "closedByName" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "countedCents" INTEGER NOT NULL,
    "expectedCents" INTEGER NOT NULL,
    "differenceCents" INTEGER NOT NULL,
    "summary" JSONB NOT NULL,

    CONSTRAINT "DayClose_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DayClose_accountId_dayLabel_key" ON "DayClose"("accountId", "dayLabel");

ALTER TABLE "DayClose" ADD CONSTRAINT "DayClose_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;
