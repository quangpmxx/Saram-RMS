"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Building2,
  Bus,
  Calculator,
  CalendarCheck,
  CalendarDays,
  Clapperboard,
  MessagesSquare,
  ClipboardList,
  Copy,
  Globe,
  Handshake,
  History,
  LayoutDashboard,
  Lock,
  Megaphone,
  Settings2,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wallet,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { isNavActive } from "@/lib/nav-active";

export const NAV_ICONS = {
  home: LayoutDashboard,
  candidates: Users,
  accounts: UserCog,
  teams: Building2,
  calendar: CalendarDays,
  reports: BarChart3,
  duplicates: Copy,
  auditLog: History,
  settings: Settings2,
  shuttle: Bus,
  accounting: Calculator,
  payslip: Wallet,
  attendance: CalendarCheck,
  salesEntry: TrendingUp,
  orderManagement: Handshake,
  recruitment: ClipboardList,
  marketingHub: Megaphone,
  media: Clapperboard,
  zalo: MessagesSquare,
  permissions: ShieldCheck,
  websiteContacts: Globe,
  ai: Sparkles,
} satisfies Record<string, LucideIcon>;

export type NavIconKey = keyof typeof NAV_ICONS;

export interface NavItem {
  href: string;
  label: string;
  icon: NavIconKey;
  /** Không có quyền vào trang: hiện mờ + khoá, không bấm được. */
  locked?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

const LOCKED_TITLE = "Bạn không có quyền vào trang này";

/**
 * Menu trái theo nhóm (Global UI Redesign 2026-12-26).
 * Icon luôn đứng yên ở cùng vị trí (cách mép trái 22px = giữa khung 64px) — khi mở/thu chỉ chữ
 * hiện/ẩn, nên không giật. Giữa các nhóm chỉ có vạch mờ, không hiện tên nhóm.
 */
export function SidebarNav({ groups, collapsed = false }: { groups: NavGroup[]; collapsed?: boolean }) {
  const pathname = usePathname();

  const labelCls = cn(
    "min-w-0 flex-1 overflow-hidden whitespace-nowrap text-left transition-[opacity,max-width] duration-200",
    collapsed ? "max-w-0 opacity-0" : "max-w-[170px] opacity-100 delay-75",
  );

  return (
    <nav className="flex flex-col px-2.5 pb-3">
      {groups.map((group, gi) => (
        <div key={group.label}>
          {/* Không hiện tên nhóm (user 2026-12-26), chỉ vạch mờ ngăn cách giữa các nhóm. */}
          {gi > 0 && <div aria-hidden className="mx-3 my-2 h-px bg-white/10" />}
          <div className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const Icon = NAV_ICONS[item.icon];
              if (item.locked) {
                return (
                  <span
                    key={item.href + item.label}
                    title={LOCKED_TITLE}
                    aria-disabled="true"
                    className="flex h-9 cursor-not-allowed items-center gap-3 rounded-lg px-3 text-sm font-medium text-[#c9d5ea] opacity-35"
                  >
                    <Icon className="size-5 shrink-0" strokeWidth={1.8} />
                    <span className={labelCls}>{item.label}</span>
                    {!collapsed && <Lock className="size-3.5 shrink-0" strokeWidth={2} />}
                  </span>
                );
              }
              const active = isNavActive(pathname, item.href);
              return (
                <Link
                  key={item.href + item.label}
                  href={item.href}
                  title={collapsed ? item.label : undefined}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group relative flex h-9 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors duration-150",
                    active ? "bg-[#1e3a66] text-white" : "text-[#c9d5ea] hover:bg-white/[0.06] hover:text-white",
                  )}
                >
                  {active && <span aria-hidden className="absolute top-2 bottom-2 -left-2.5 w-[3px] rounded-r-full bg-[#f97316]" />}
                  <Icon
                    className={cn(
                      "size-5 shrink-0 transition-colors duration-150",
                      active ? "text-[#fb923c]" : "text-[#8ea2c4] group-hover:text-white",
                    )}
                    strokeWidth={active ? 2.1 : 1.8}
                  />
                  <span className={labelCls}>{item.label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
