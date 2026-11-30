-- Mã thiết bị check in (2026-11-30): bắt "trùng thiết bị" thay cho "trùng IP".
ALTER TABLE "checkin_records" ADD COLUMN "device_id" VARCHAR(64);
