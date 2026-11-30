-- Phạt đi muộn / không check in (trang Chấm công)
CREATE TABLE "late_penalty_settings" (
    "id" UUID NOT NULL,
    "tiers" JSONB NOT NULL DEFAULT '[]',
    "absent_amount" INTEGER NOT NULL DEFAULT 0,
    "updated_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "late_penalty_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "late_penalty_notes" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "reason" VARCHAR(500),
    "waived" BOOLEAN NOT NULL DEFAULT false,
    "updated_by" UUID NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "late_penalty_notes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "late_penalty_notes_account_id_date_key" ON "late_penalty_notes"("account_id", "date");
CREATE INDEX "late_penalty_notes_date_idx" ON "late_penalty_notes"("date");
