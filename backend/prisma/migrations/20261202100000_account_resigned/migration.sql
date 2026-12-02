ALTER TABLE "accounts" ADD COLUMN "resigned_on" DATE;

-- Bảng lương (2026-12-02): thành phần "Phạt đi muộn" lấy số từ trang Phạt đi muộn.
-- Chỉ thêm khi đã có thành phần lương (máy mới tự tạo đủ từ mẫu khi mở trang).
INSERT INTO "payroll_components" ("id", "code", "name", "nature", "formula", "show_on_payslip", "sort_order", "created_at", "updated_at")
SELECT gen_random_uuid(), 'PHAT_DI_MUON', 'Phạt đi muộn', 'deduction', 'TIEN_PHAT_DI_MUON', true,
       COALESCE((SELECT "sort_order" FROM "payroll_components" WHERE "code" = 'PHAT'), 0), now(), now()
WHERE EXISTS (SELECT 1 FROM "payroll_components")
ON CONFLICT ("code") DO NOTHING;

UPDATE "payroll_templates"
SET "items" = "items" || '[{"code":"PHAT_DI_MUON"}]'::jsonb
WHERE "is_default" = true
  AND NOT ("items" @> '[{"code":"PHAT_DI_MUON"}]'::jsonb)
  AND EXISTS (SELECT 1 FROM "payroll_components" WHERE "code" = 'PHAT_DI_MUON');

-- Trợ lý AI (2026-12-02): bong bóng suy nghĩ cạnh nút AI, mỗi dòng 1 câu.
ALTER TABLE "ai_assistant_config" ADD COLUMN "thoughts" TEXT;
