-- Bảng lương theo văn phòng (2026-12-07): mỗi văn phòng 1 bảng lương/tháng.
-- Bảng lương cũ (tính chung toàn công ty) mặc định thuộc Hà Nội.
ALTER TABLE "payrolls" ADD COLUMN "office" VARCHAR(20) NOT NULL DEFAULT 'hanoi';

-- Doanh số Sale tải từ file Excel của kế toán (số đếm lao động CT/TV theo từng sale).
ALTER TABLE "payrolls" ADD COLUMN "sales_import" JSONB;

-- Thành phần "Hoa hồng Leader / Quản lý": mặc định 0, kế toán đặt công thức riêng từng người
-- (Leader: SO_LD_TEAM * mức, Quản lý: SO_LD_TOAN_BO * mức). Chỉ thêm khi đã có thành phần lương.
INSERT INTO "payroll_components" ("id", "code", "name", "nature", "formula", "show_on_payslip", "sort_order", "created_at", "updated_at")
SELECT gen_random_uuid(), 'HOA_HONG_QUAN_LY', 'Hoa hồng Leader / Quản lý', 'income', '0', true,
       COALESCE((SELECT "sort_order" FROM "payroll_components" WHERE "code" = 'DOANH_SO'), 0), now(), now()
WHERE EXISTS (SELECT 1 FROM "payroll_components")
ON CONFLICT ("code") DO NOTHING;

UPDATE "payroll_templates"
SET "items" = "items" || '[{"code":"HOA_HONG_QUAN_LY"}]'::jsonb
WHERE "is_default" = true
  AND NOT ("items" @> '[{"code":"HOA_HONG_QUAN_LY"}]'::jsonb)
  AND EXISTS (SELECT 1 FROM "payroll_components" WHERE "code" = 'HOA_HONG_QUAN_LY');

DROP INDEX "payrolls_year_month_key";
CREATE UNIQUE INDEX "payrolls_year_month_office_key" ON "payrolls"("year", "month", "office");
