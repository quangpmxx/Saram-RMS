-- Đơn nghỉ phép: tick "Dùng phép" (đơn cũ = true, giữ cách chấm NP cũ)
ALTER TABLE "leave_requests" ADD COLUMN "use_leave" BOOLEAN NOT NULL DEFAULT true;
