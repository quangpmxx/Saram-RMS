-- Danh sách điện thoại/máy tính bảng của từng nhân viên (2026-12-04)
CREATE TABLE "account_devices" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "device_id" VARCHAR(64) NOT NULL,
    "device" VARCHAR(50) NOT NULL,
    "operating_system" VARCHAR(50),
    "browser" VARCHAR(50),
    "user_agent" VARCHAR(500),
    "last_ip" VARCHAR(64),
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_devices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "account_devices_account_id_device_id_key" ON "account_devices"("account_id", "device_id");
CREATE INDEX "account_devices_device_id_idx" ON "account_devices"("device_id");

ALTER TABLE "account_devices" ADD CONSTRAINT "account_devices_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
