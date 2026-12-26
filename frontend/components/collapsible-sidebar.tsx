"use client";

import { useEffect, useRef, useState } from "react";
import { Pin, PinOff } from "lucide-react";
import { Logo } from "@/components/logo";
import { SidebarNav, type NavGroup } from "@/components/sidebar-nav";
import { cn } from "@/lib/cn";
import { useBirthdayTheme } from "@/lib/birthday-theme-context";

const COLLAPSED = 64;
const EXPANDED = 240;

/**
 * Menu trái (Global UI Redesign 2026-12-26; cơ chế hover từ 2026-11-11):
 * - Thu gọn 64px (chỉ icon), rê chuột → mở 240px ĐÈ lên nội dung (không đẩy bảng, không giật).
 * - Nút ghim: giữ mở 240px, lúc đó cột giữ chỗ cũng rộng 240px nên nội dung tự lùi sang, không bị che.
 *   Lựa chọn lưu localStorage theo từng tài khoản.
 * - Nền navy #102344; ngày sinh nhật giữ nền hồng như cũ.
 */
export function CollapsibleSidebar({ navGroups, userId }: { navGroups: NavGroup[]; userId: string }) {
  const [isHovered, setIsHovered] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const storageKey = `saram_rms_sidebar_pinned:${userId}`;
  const { hasBirthdayToday, decorationsHidden } = useBirthdayTheme();
  const birthdayActive = hasBirthdayToday && !decorationsHidden;
  const isExpanded = isPinned || isHovered;

  useEffect(() => {
    try {
      // Đọc lựa chọn ghim sau khi tải trang (localStorage chỉ có ở trình duyệt).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsPinned(localStorage.getItem(storageKey) === "1");
    } catch {
      /* trình duyệt chặn lưu trữ: coi như chưa ghim */
    }
  }, [storageKey]);

  function togglePin() {
    const next = !isPinned;
    setIsPinned(next);
    if (!next) setIsHovered(false);
    try {
      localStorage.setItem(storageKey, next ? "1" : "0");
    } catch {
      /* bỏ qua */
    }
  }

  // Chờ một nhịp rồi mới mở: rê chuột lướt ngang qua mép trái không làm sidebar bật ra rồi thụt vào.
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function cancelOpen() {
    if (openTimer.current) clearTimeout(openTimer.current);
    openTimer.current = null;
  }
  useEffect(() => cancelOpen, []);

  return (
    // <aside> giữ chỗ trong bố cục: 64px, hoặc 240px khi ghim. Khung thật bên trong (absolute)
    // mới đổi rộng khi hover → đè lên nội dung. z-[51]: trên header (z-50), dưới popup (z-[55]+).
    <aside
      className="relative z-[51] hidden shrink-0 transition-[width] duration-200 ease-[cubic-bezier(0.2,0,0,1)] md:block"
      style={{ width: isPinned ? EXPANDED : COLLAPSED }}
    >
      <div
        onMouseEnter={() => {
          if (isPinned) return;
          cancelOpen();
          openTimer.current = setTimeout(() => setIsHovered(true), 120);
        }}
        onMouseLeave={() => {
          cancelOpen();
          setIsHovered(false);
        }}
        style={{ width: isExpanded ? EXPANDED : COLLAPSED }}
        className={cn(
          "absolute inset-y-0 left-0 flex flex-col overflow-hidden transition-[width,box-shadow] duration-200 ease-[cubic-bezier(0.2,0,0,1)]",
          birthdayActive
            ? "bg-gradient-to-b from-pink-700 via-fuchsia-800 to-brand-950"
            : "app-sidebar bg-gradient-to-b from-[#102344] to-[#0b1a35]",
          isHovered && !isPinned ? "shadow-[8px_0_24px_-6px_rgb(11_26_53_/_0.45)]" : "shadow-[inset_-1px_0_0_rgb(255_255_255_/_0.04)]",
        )}
      >
        {birthdayActive && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="absolute inset-x-0 top-0 flex justify-center gap-2 pt-1.5 text-sm opacity-50">
              <span>🎉</span>
              <span>🎈</span>
              <span>🎊</span>
            </div>
            <span className="birthday-balloon-float absolute right-2 bottom-16 text-lg opacity-40 select-none">🎈</span>
          </div>
        )}

        <div className="relative flex shrink-0 items-center py-3.5 pl-[18px]">
          <div className={cn("overflow-hidden transition-[max-width] duration-200", isExpanded ? "max-w-[170px]" : "max-w-[28px]")}>
            <Logo variant="light" size="xs" showWordmark slogan="Make Saram Great Again" href="/" className="w-max" />
          </div>
          <button
            type="button"
            onClick={togglePin}
            title={isPinned ? "Bỏ ghim menu" : "Ghim menu luôn mở"}
            aria-label={isPinned ? "Bỏ ghim menu" : "Ghim menu luôn mở"}
            aria-pressed={isPinned}
            className={cn(
              "absolute right-2.5 flex size-7 items-center justify-center rounded-md transition-[opacity,background-color,color] duration-150",
              isPinned ? "bg-white/10 text-[#fb923c] hover:bg-white/15" : "text-[#8ea2c4] hover:bg-white/10 hover:text-white",
              isExpanded ? "opacity-100 delay-100" : "pointer-events-none opacity-0",
            )}
          >
            {isPinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
          </button>
        </div>

        <div className={cn("app-sidebar-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto pt-2.5", !isExpanded && "app-sidebar-scroll-hidden")}>
          <SidebarNav groups={navGroups} collapsed={!isExpanded} />
        </div>

        <div
          className={cn(
            "shrink-0 border-t border-white/[0.06] px-4 py-2.5 whitespace-nowrap transition-opacity duration-150",
            isExpanded ? "opacity-100 delay-100" : "opacity-0",
          )}
          aria-hidden={!isExpanded}
        >
          <p className="text-[11px] text-[#7d90b3]">Saram CRM · Nội bộ</p>
          <p className="text-[11px] text-[#7d90b3]">
            ©PMQ ·{" "}
            <a
              href={process.env.NEXT_PUBLIC_WEBSITE_URL ?? "https://saramvina.com"}
              target="_blank"
              rel="noopener noreferrer"
              tabIndex={isExpanded ? 0 : -1}
              className="underline-offset-2 hover:text-white hover:underline"
            >
              saramvina.com
            </a>
          </p>
        </div>
      </div>
    </aside>
  );
}
