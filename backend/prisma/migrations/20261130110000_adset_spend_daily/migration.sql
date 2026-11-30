-- Chi tiêu theo ad set theo ngày (thay bảng theo chiến dịch, chưa có dữ liệu thật): giá số từng ad set
-- ở bảng Data theo ad set + vẫn chia chi phí theo "[MÃ]" trong tên chiến dịch (mỗi dòng có tên camp).
DROP TABLE "ad_spend_campaign_daily";

CREATE TABLE "ad_spend_adset_daily" (
    "id" UUID NOT NULL,
    "ad_account_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "campaign_id" VARCHAR(64) NOT NULL,
    "campaign_name" VARCHAR(255) NOT NULL,
    "adset_id" VARCHAR(64) NOT NULL,
    "adset_name" VARCHAR(255) NOT NULL,
    "spend" DECIMAL(18,2) NOT NULL,
    "synced_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_spend_adset_daily_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ad_spend_adset_daily_ad_account_id_date_adset_id_key" ON "ad_spend_adset_daily"("ad_account_id", "date", "adset_id");
CREATE INDEX "ad_spend_adset_daily_date_idx" ON "ad_spend_adset_daily"("date");
CREATE INDEX "ad_spend_adset_daily_adset_id_idx" ON "ad_spend_adset_daily"("adset_id");
ALTER TABLE "ad_spend_adset_daily" ADD CONSTRAINT "ad_spend_adset_daily_ad_account_id_fkey" FOREIGN KEY ("ad_account_id") REFERENCES "ad_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
