-- Lịch trực theo tuần (trang Báo cáo)
CREATE TABLE "duty_rosters" (
    "id" UUID NOT NULL,
    "week_start" DATE NOT NULL,
    "cells" JSONB NOT NULL DEFAULT '{}',
    "updated_by" UUID NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "duty_rosters_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "duty_rosters_week_start_key" ON "duty_rosters"("week_start");
