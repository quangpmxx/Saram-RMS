-- Mã MKT của nhân viên + chi tiêu theo chiến dịch theo ngày (chia chi phí TKQC dùng chung theo "[MÃ]" trong tên camp)
ALTER TABLE "accounts" ADD COLUMN "mkt_code" VARCHAR(16);
CREATE UNIQUE INDEX "accounts_mkt_code_key" ON "accounts"("mkt_code");

CREATE TABLE "ad_spend_campaign_daily" (
    "id" UUID NOT NULL,
    "ad_account_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "campaign_id" VARCHAR(64) NOT NULL,
    "campaign_name" VARCHAR(255) NOT NULL,
    "spend" DECIMAL(18,2) NOT NULL,
    "synced_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_spend_campaign_daily_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ad_spend_campaign_daily_ad_account_id_date_campaign_id_key" ON "ad_spend_campaign_daily"("ad_account_id", "date", "campaign_id");
CREATE INDEX "ad_spend_campaign_daily_date_idx" ON "ad_spend_campaign_daily"("date");
ALTER TABLE "ad_spend_campaign_daily" ADD CONSTRAINT "ad_spend_campaign_daily_ad_account_id_fkey" FOREIGN KEY ("ad_account_id") REFERENCES "ad_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
