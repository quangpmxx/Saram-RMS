-- Tách bảng lương cũ theo văn phòng (2026-12-07): bảng lương lập trước khi có cột office
-- tính chung cả công ty và đều bị coi là Hà Nội. Mỗi phiếu của nhân viên VP khác được chuyển
-- sang bảng lương cùng tháng của đúng VP đó (tạo mới, giữ nguyên trạng thái / ngày chốt / gửi
-- / hoàn thành). Không đổi số tiền, không xoá phiếu nào.
INSERT INTO "payrolls" ("id", "year", "month", "office", "status", "locked_at", "sent_at", "completed_at", "created_by", "created_at", "updated_at")
SELECT gen_random_uuid(), p."year", p."month", a."office", p."status", p."locked_at", p."sent_at", p."completed_at", p."created_by", p."created_at", now()
FROM "payrolls" p
JOIN "payroll_slips" s ON s."payroll_id" = p."id"
JOIN "accounts" a ON a."id" = s."account_id"
WHERE a."office" <> p."office"
GROUP BY p."id", a."office"
ON CONFLICT ("year", "month", "office") DO NOTHING;

UPDATE "payroll_slips" s
SET "payroll_id" = np."id"
FROM "payrolls" p, "accounts" a, "payrolls" np
WHERE s."payroll_id" = p."id"
  AND a."id" = s."account_id"
  AND a."office" <> p."office"
  AND np."year" = p."year" AND np."month" = p."month" AND np."office" = a."office"
  AND np."id" <> p."id"
  AND NOT EXISTS (
    SELECT 1 FROM "payroll_slips" x WHERE x."payroll_id" = np."id" AND x."account_id" = s."account_id"
  );
