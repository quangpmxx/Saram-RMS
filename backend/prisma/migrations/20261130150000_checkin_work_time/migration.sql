-- Chấm công phần mềm: giờ đi làm theo văn phòng + số phút muộn của lượt check in
ALTER TABLE "company_location_configs" ADD COLUMN "work_start_time" VARCHAR(5);
ALTER TABLE "company_location_configs" ADD COLUMN "late_grace_minutes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "checkin_records" ADD COLUMN "late_minutes" INTEGER;
