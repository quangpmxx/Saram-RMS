"use client";

import { hasCap } from "@/lib/capabilities";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, FilePlus2, LogOut, MessageSquareWarning, Settings } from "lucide-react";
import { clientApi } from "@/lib/api-client";
import { useToast } from "@/lib/toast-context";
import { CreateAnonymousFeedbackModal } from "@/app/(dashboard)/requests/create-anonymous-feedback-modal";
import { ACCOUNT_ROLE_LABEL, type Account, type AccountRole } from "@/lib/types";
import { roleAccentTextStyle } from "@/lib/role-accent";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/lib/cn";

/**
 * Nút "Tạo đơn" (yêu cầu trực tiếp người dùng, 2026-07-16): mọi tài khoản
 * nhân viên TRỪ Quản lý/Leader — tức chỉ MKT/Sale (Admin không phải "nhân
 * viên", Quản lý/Leader bị loại rõ theo đúng yêu cầu). Chuyển tới /requests
 * — trang hiện mục "Tạo đơn xin nghỉ phép" (module đầu tiên trong nhóm
 * "Tạo đơn", các loại đơn khác sẽ bổ sung sau). Từ 2026-11-07: ai có quyền
 * leave.create; từ 2026-12-01 cả Leader (user: Leader cũng cần nút này như nhân viên).
 */
/**
 * Đơn phản ánh ẩn danh (2026-10-28): mọi tài khoản TRỪ Quản lý/Admin (người
 * nhận đơn) — khớp anonymous-feedback.service.ts. Đặt thêm ở đây vì Kế toán/
 * NV QL Đơn hàng/NV Đưa đón mặc định không vào được trang Chấm công (nơi có
 * nút gửi chính) — mở thẳng popup tại trang đang đứng.
 */
const FEEDBACK_HIDDEN_ROLES: AccountRole[] = ["admin", "manager"];

/**
 * Tinh chỉnh trang đăng nhập/khu vực tài khoản (dự án phụ — nâng cấp toàn
 * diện): gộp avatar + tên + vai trò thành 1 cụm mở dropdown ("bấm hoặc rê
 * chuột" — cả 2 cách đều mở được), thay cho nút "Đăng xuất" đứng riêng.
 * Dropdown gồm đúng 2 mục: Cài đặt tài khoản (chuyển trang /account-settings,
 * không mở popup — popup từng bị giới hạn chiều cao khó xem trên màn nhỏ),
 * Đăng xuất.
 */
export function UserMenu({ user }: { user: Account }) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const toast = useToast();
  const containerRef = useRef<HTMLDivElement>(null);
  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setIsOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  function handleMouseEnter() {
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    setIsOpen(true);
  }

  function handleMouseLeave() {
    closeTimeoutRef.current = setTimeout(() => setIsOpen(false), 150);
  }

  async function handleLogout() {
    setIsLoggingOut(true);
    try {
      await clientApi("/logout", { method: "POST" });
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  return (
    <>
      <div ref={containerRef} className="relative" onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave}>
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-haspopup="menu"
          aria-expanded={isOpen}
          className={cn("flex items-center gap-2 rounded-lg py-0.5 pr-1 pl-1.5 transition-colors duration-150 hover:bg-slate-100", isOpen && "bg-slate-100")}
        >
          {/* UI Polish — tinh chỉnh mật độ hiển thị: thu nhỏ font tên/chức vụ. */}
          <div className="hidden text-right text-xs leading-tight sm:block">
            <p className="font-medium text-slate-800">{user.full_name}</p>
            <p className="text-[11px] text-slate-500">
              <span style={roleAccentTextStyle(user.role)}>{ACCOUNT_ROLE_LABEL[user.role]}</span>
              {user.team_name ? ` · ${user.team_name}` : ""}
            </p>
          </div>
          {/* UI Polish — thu nhỏ avatar ~11% (h-9/w-9 mặc định → h-8/w-8). */}
          <Avatar fullName={user.full_name} avatarUrl={user.avatar_url} className="h-8 w-8 md:h-7 md:w-7" />
          <ChevronDown
            className={cn(
              "hidden h-4 w-4 shrink-0 text-slate-400 transition-transform sm:block",
              isOpen && "rotate-180",
            )}
            strokeWidth={2}
          />
        </button>

        {isOpen && (
          <div
            role="menu"
            className="ui-pop-in absolute top-full right-0 z-30 mt-2 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-[var(--ui-shadow-pop)]"
          >
            <div className="mb-1 flex items-center gap-2.5 border-b border-slate-100 px-2 pt-1 pb-2.5">
              <Avatar fullName={user.full_name} avatarUrl={user.avatar_url} className="h-9 w-9" />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900">{user.full_name}</p>
                <p className="truncate text-xs text-slate-500">
                  {ACCOUNT_ROLE_LABEL[user.role]}
                  {user.team_name ? ` · ${user.team_name}` : ""}
                </p>
              </div>
            </div>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setIsOpen(false);
                router.push("/account-settings");
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-slate-700 transition-colors duration-150 hover:bg-slate-100"
            >
              <Settings className="h-4 w-4 text-slate-400" strokeWidth={2} />
              Cài đặt tài khoản
            </button>
            {hasCap(user, "leave.create") && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsOpen(false);
                  router.push("/attendance?tab=requests");
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-slate-700 transition-colors duration-150 hover:bg-slate-100"
              >
                <FilePlus2 className="h-4 w-4 text-slate-400" strokeWidth={2} />
                Tạo đơn
              </button>
            )}
            {!FEEDBACK_HIDDEN_ROLES.includes(user.role) && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsOpen(false);
                  setShowFeedback(true);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-slate-700 transition-colors duration-150 hover:bg-slate-100"
              >
                <MessageSquareWarning className="h-4 w-4 text-slate-400" strokeWidth={2} />
                Gửi phản ánh ẩn danh
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              disabled={isLoggingOut}
              onClick={() => void handleLogout()}
              className="mt-1 flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-red-600 transition-colors duration-150 hover:bg-red-50 disabled:opacity-50"
            >
              <LogOut className="h-4 w-4" strokeWidth={2} />
              {isLoggingOut ? "Đang đăng xuất..." : "Đăng xuất"}
            </button>
          </div>
        )}
      </div>
      {/* Ngoài khối hover của menu — sự kiện chuột trong popup (portal) không làm menu mở lại. */}
      {showFeedback && (
        <CreateAnonymousFeedbackModal
          onClose={() => setShowFeedback(false)}
          onCreated={() => {
            setShowFeedback(false);
            toast.success("Đã gửi đơn phản ánh ẩn danh");
          }}
        />
      )}
    </>
  );
}
