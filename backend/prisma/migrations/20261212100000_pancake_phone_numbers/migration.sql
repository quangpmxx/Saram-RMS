-- Up lại số trong cùng box chat Pancake (2026-12-12): lưu mọi SĐT đã thấy trong hội thoại.
ALTER TABLE "pancake_conversations" ADD COLUMN "phone_numbers" VARCHAR(20)[] NOT NULL DEFAULT ARRAY[]::VARCHAR(20)[];

UPDATE "pancake_conversations" SET "phone_numbers" = ARRAY["phone_number"] WHERE "phone_number" IS NOT NULL;
