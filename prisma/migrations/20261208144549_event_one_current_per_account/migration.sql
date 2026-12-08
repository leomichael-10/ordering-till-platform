-- CreateIndex
CREATE UNIQUE INDEX "Event_one_current_per_account" ON "Event"("accountId") WHERE "isCurrent" = true;
