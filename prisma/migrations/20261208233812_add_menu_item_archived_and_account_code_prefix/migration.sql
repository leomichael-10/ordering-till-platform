-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN "archived" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable: Account.codePrefix, backfilled before being made NOT NULL
ALTER TABLE "Account" ADD COLUMN "codePrefix" TEXT;
UPDATE "Account" SET "codePrefix" = 'CH' WHERE "slug" = 'choco';
UPDATE "Account" SET "codePrefix" = 'M9' WHERE "slug" = 'morabba3-9';
UPDATE "Account" SET "codePrefix" = UPPER(SUBSTRING(REGEXP_REPLACE("slug", '[^a-zA-Z]', '', 'g') || 'XX', 1, 2)) WHERE "codePrefix" IS NULL;
ALTER TABLE "Account" ALTER COLUMN "codePrefix" SET NOT NULL;
