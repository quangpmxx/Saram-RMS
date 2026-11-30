-- Giờ đi làm cố định: bỏ "cho phép muộn", thêm giờ riêng cho người trực ca Sáng (lấy từ Lịch trực)
ALTER TABLE "company_location_configs" DROP COLUMN "late_grace_minutes";
ALTER TABLE "company_location_configs" ADD COLUMN "duty_start_time" VARCHAR(5);
