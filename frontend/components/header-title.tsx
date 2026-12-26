"use client";

import { usePathname } from "next/navigation";
import { MODULE_REGISTRY } from "@/lib/module-registry";
import { isNavActive } from "@/lib/nav-active";
import { PageTitleSlot } from "@/lib/page-title-context";
import { NAV_ICONS } from "@/components/sidebar-nav";

/**
 * Bên trái header (Global UI Redesign 2026-12-26): icon module đang mở + tên trang.
 * Icon lấy theo đường dẫn từ MODULE_REGISTRY; trang ngoài menu (Cài đặt tài khoản...) chỉ hiện tên.
 */
export function HeaderTitle() {
  const pathname = usePathname();
  const entry = MODULE_REGISTRY.find((m) => !m.hideInNav && m.href !== "/" && isNavActive(pathname, m.href)) ??
    (pathname === "/" ? MODULE_REGISTRY.find((m) => m.code === "dashboard") : undefined);
  const Icon = entry ? NAV_ICONS[entry.icon] : null;

  return (
    <div className="flex min-w-0 items-center gap-2">
      {Icon && (
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-600 ring-1 ring-brand-100">
          <Icon className="size-4" strokeWidth={2} />
        </span>
      )}
      <PageTitleSlot />
    </div>
  );
}
