-- CreateTable
CREATE TABLE "GiftClaim" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GiftClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GiftRedemption" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "orderId" TEXT,
    "redeemedById" TEXT,
    "redeemedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GiftRedemption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GiftLink" (
    "orderId" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,

    CONSTRAINT "GiftLink_pkey" PRIMARY KEY ("orderId")
);

-- CreateIndex
CREATE UNIQUE INDEX "GiftClaim_token_key" ON "GiftClaim"("token");

-- CreateIndex
CREATE UNIQUE INDEX "GiftClaim_code_key" ON "GiftClaim"("code");

-- CreateIndex
CREATE UNIQUE INDEX "GiftClaim_orderId_key" ON "GiftClaim"("orderId");

-- CreateIndex
CREATE INDEX "GiftClaim_phone_idx" ON "GiftClaim"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "GiftRedemption_claimId_accountId_key" ON "GiftRedemption"("claimId", "accountId");

-- CreateIndex
CREATE INDEX "GiftLink_claimId_idx" ON "GiftLink"("claimId");

-- AddForeignKey
ALTER TABLE "GiftClaim" ADD CONSTRAINT "GiftClaim_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GiftRedemption" ADD CONSTRAINT "GiftRedemption_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "GiftClaim"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GiftRedemption" ADD CONSTRAINT "GiftRedemption_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GiftRedemption" ADD CONSTRAINT "GiftRedemption_redeemedById_fkey" FOREIGN KEY ("redeemedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GiftLink" ADD CONSTRAINT "GiftLink_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GiftLink" ADD CONSTRAINT "GiftLink_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "GiftClaim"("id") ON DELETE CASCADE ON UPDATE CASCADE;
