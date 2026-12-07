-- Bảo hiểm mặc định 525.000 cho mọi người (user 2026-12-07). Chỉ đổi khi khoản "Bảo hiểm"
-- còn công thức gốc "0" (kế toán chưa tự sửa); công thức riêng từng người vẫn được ưu tiên.
UPDATE "payroll_components"
SET "formula" = '525000', "updated_at" = now()
WHERE "code" = 'BAO_HIEM' AND "formula" = '0';
