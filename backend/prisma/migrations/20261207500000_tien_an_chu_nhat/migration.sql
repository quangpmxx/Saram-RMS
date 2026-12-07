-- Tiền ăn tính cả công Chủ nhật (user 2026-12-07): bỏ giới hạn MIN(..., CONG_CHUAN) — công chuẩn
-- không gồm Chủ nhật nên trước đây công Chủ nhật bị cắt. Chỉ đổi khi kế toán chưa tự sửa công thức.
UPDATE "payroll_components"
SET "formula" = '30000 * CONG_THUC_TE', "updated_at" = now()
WHERE "code" = 'TIEN_AN' AND "formula" = '30000 * MIN(CONG_THUC_TE, CONG_CHUAN)';
