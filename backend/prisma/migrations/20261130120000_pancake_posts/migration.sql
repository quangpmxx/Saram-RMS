-- Nội dung + ảnh thu nhỏ bài page Pancake, lưu lâu dài (chỉ đồng bộ khi bấm nút ở Marketing Hub)
CREATE TABLE "pancake_posts" (
    "post_id" VARCHAR(128) NOT NULL,
    "pancake_page_id" UUID NOT NULL,
    "message" TEXT,
    "thumbnail_url" TEXT,
    "posted_at" TIMESTAMP(3),
    "synced_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pancake_posts_pkey" PRIMARY KEY ("post_id")
);
CREATE INDEX "pancake_posts_pancake_page_id_idx" ON "pancake_posts"("pancake_page_id");
ALTER TABLE "pancake_posts" ADD CONSTRAINT "pancake_posts_pancake_page_id_fkey" FOREIGN KEY ("pancake_page_id") REFERENCES "pancake_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
