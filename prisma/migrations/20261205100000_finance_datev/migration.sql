-- DATEV-Export (ADR-0024): Berater-/Mandantennummer, Kontenrahmen, Sachkontenlänge, Anfangsbestände; Kontonummer je Geldkonto und Kategorie.
ALTER TABLE "FinanceSettings"
  ADD COLUMN "datevConsultantNumber" INTEGER,
  ADD COLUMN "datevClientNumber" INTEGER,
  ADD COLUMN "datevChart" TEXT,
  ADD COLUMN "datevAccountLength" INTEGER,
  ADD COLUMN "datevIncludeOpening" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "FinanceSettings" ADD CONSTRAINT "FinanceSettings_datev_chk" CHECK (
  ("datevConsultantNumber" IS NULL OR "datevConsultantNumber" BETWEEN 1001 AND 9999999) AND
  ("datevClientNumber" IS NULL OR "datevClientNumber" BETWEEN 1 AND 99999) AND
  ("datevChart" IS NULL OR "datevChart" IN ('42','49')) AND
  ("datevAccountLength" IS NULL OR "datevAccountLength" BETWEEN 4 AND 8));
ALTER TABLE "FinanceAccount" ADD COLUMN "datevAccount" TEXT;
ALTER TABLE "FinanceAccount" ADD CONSTRAINT "FinanceAccount_datev_chk"
  CHECK ("datevAccount" IS NULL OR ("datevAccount" ~ '^[0-9]{4,8}$' AND "datevAccount" !~ '^0+$'));
ALTER TABLE "FinanceCategory" ADD COLUMN "datevAccount" TEXT;
ALTER TABLE "FinanceCategory" ADD CONSTRAINT "FinanceCategory_datev_chk"
  CHECK ("datevAccount" IS NULL OR ("datevAccount" ~ '^[0-9]{4,8}$' AND "datevAccount" !~ '^0+$'));
