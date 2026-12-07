-- Nghỉ lễ L hưởng 100% lương cơ bản (user 2026-12-07): thành phần "Lương nghỉ lễ 100%" riêng,
-- công L không còn cộng vào công thử việc / chính thức. Chỉ thêm khi đã có thành phần lương.
INSERT INTO "payroll_components" ("id", "code", "name", "nature", "formula", "show_on_payslip", "sort_order", "created_at", "updated_at")
SELECT gen_random_uuid(), 'LUONG_NGHI_LE', 'Lương nghỉ lễ 100%', 'income', 'LUONG_CO_BAN / CONG_CHUAN * NGAY_LE', true,
       COALESCE((SELECT "sort_order" FROM "payroll_components" WHERE "code" = 'LUONG_CHINH_THUC'), 0), now(), now()
WHERE EXISTS (SELECT 1 FROM "payroll_components")
ON CONFLICT ("code") DO NOTHING;

-- Đưa vào MỌI mẫu bảng lương đang có (đứng ngay sau "Lương chính thức"; mẫu không có dòng đó thì
-- thêm cuối), để không ai mất tiền ngày lễ sau khi tách khỏi công chính thức.
UPDATE "payroll_templates" t
SET "items" = (
  SELECT jsonb_agg(x.item ORDER BY x.pos)
  FROM (
    SELECT e.item, e.ord * 2 AS pos FROM jsonb_array_elements(t."items") WITH ORDINALITY AS e(item, ord)
    UNION ALL
    SELECT '{"code":"LUONG_NGHI_LE"}'::jsonb,
           COALESCE((SELECT e2.ord * 2 + 1 FROM jsonb_array_elements(t."items") WITH ORDINALITY AS e2(item, ord)
                     WHERE e2.item->>'code' = 'LUONG_CHINH_THUC' LIMIT 1), 1000000)
  ) x
), "updated_at" = now()
WHERE jsonb_typeof(t."items") = 'array'
  AND NOT (t."items" @> '[{"code":"LUONG_NGHI_LE"}]'::jsonb)
  AND EXISTS (SELECT 1 FROM "payroll_components" WHERE "code" = 'LUONG_NGHI_LE');
