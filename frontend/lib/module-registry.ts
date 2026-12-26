import type { NavIconKey } from "@/components/sidebar-nav";
import type { AccountRole } from "./types";

/**
 * Dự án phụ — nâng cấp toàn diện (2026-07-24, yêu cầu trực tiếp người
 * dùng): "Phân quyền" phiên bản đơn giản — nguồn DUY NHẤT liệt kê module
 * trên sidebar, dùng chung cho: menu (layout.tsx), gate từng trang
 * (module-permission.ts#requirePageAccess), và trang Admin "Phân quyền".
 * Danh sách + `defaultRoles` phải khớp ĐÚNG với
 * backend/src/module-permission/module-registry.ts (2 file không import
 * chung được vì Next.js/NestJS là 2 dự án riêng) — sửa 1 bên nhớ sửa bên
 * kia.
 */
export interface ModuleRegistryEntry {
  code: string;
  href: string;
  label: string;
  icon: NavIconKey;
  defaultRoles: AccountRole[];
  /** Không hiện trên menu trái (vẫn có trong trang Phân quyền). */
  hideInNav?: boolean;
}

export const MODULE_REGISTRY: ModuleRegistryEntry[] = [
  { code: "dashboard", href: "/", label: "Trang chủ Dashboard", icon: "home", defaultRoles: ["admin", "manager", "leader", "mkt", "sale", "sup_leader"] },
  {
    code: "candidates",
    href: "/candidates",
    label: "Data lao động",
    icon: "candidates",
    defaultRoles: ["admin", "manager", "mkt", "leader", "sale", "sup_leader"],
  },
  // Lịch tuyển dụng (2026-11-11): Admin/Quản lý/Leader/Sub Leader sửa, Sale chỉ xem. Khớp backend module-registry.ts.
  {
    code: "recruitment-schedule",
    href: "/recruitment-schedule",
    label: "Lịch tuyển dụng",
    icon: "recruitment",
    defaultRoles: ["admin", "manager", "leader", "sup_leader", "sale"],
  },
  // Marketing Hub — khung sườn, chưa có nghiệp vụ (2026-11-01). Khớp backend/src/module-permission/module-registry.ts.
  {
    code: "marketing-hub",
    href: "/marketing-hub",
    label: "Marketing Hub",
    icon: "marketingHub",
    defaultRoles: ["admin", "manager", "mkt"],
  },
  // Media (2026-11-14). Khớp backend module-registry.ts; quyền nhỏ ở capability-catalog (module 'media').
  {
    code: "media",
    href: "/media",
    label: "Media",
    icon: "media",
    defaultRoles: ["admin", "manager", "mkt", "media_staff"],
  },
  // Zalo Hub (2026-12-08). Khớp backend module-registry.ts; quyền zalo.manage ở capability-catalog.
  {
    code: "zalo-hub",
    href: "/zalo-hub",
    label: "Zalo Hub",
    icon: "zalo",
    defaultRoles: ["admin", "manager", "leader", "sale", "sup_leader"],
  },
  // Trang web công ty (2026-11-16): sửa chữ tại chỗ trên saramvina.com — không có trang trong CRM.
  {
    code: "website",
    href: "/",
    label: "Sửa nội dung website",
    icon: "home",
    hideInNav: true,
    defaultRoles: ["admin"],
  },
  // Doanh nghiệp gửi nhu cầu tuyển dụng từ form trên saramvina.com (2026-11-16).
  {
    code: "website-contacts",
    href: "/website-contacts",
    label: "Liên hệ từ website",
    icon: "websiteContacts",
    // 2026-11-17: bỏ khỏi menu trái — mở bằng nút biểu tượng nhỏ ở trang Data lao động.
    hideInNav: true,
    defaultRoles: ["admin", "manager"],
  },
  {
    code: "shuttle",
    href: "/shuttle",
    label: "Danh sách đưa đón",
    icon: "shuttle",
    defaultRoles: ["admin", "manager", "leader", "mkt", "sale", "sup_leader"],
  },
  { code: "reports", href: "/reports", label: "Báo cáo/Lịch trực", icon: "reports", defaultRoles: ["admin", "manager", "leader", "sale", "sup_leader"] },
  {
    code: "attendance",
    href: "/attendance",
    label: "Chấm công",
    icon: "attendance",
    defaultRoles: ["admin", "manager", "leader", "mkt", "sale", "sup_leader"],
  },
  { code: "accounting", href: "/accounting", label: "Kế toán", icon: "accounting", defaultRoles: ["admin", "accounting", "manager"] },
  {
    code: "ai-assistant",
    href: "/",
    label: "Trợ lý AI",
    icon: "ai",
    // Nút logo AI nổi góc phải dưới, không có trang riêng (2026-11-25).
    hideInNav: true,
    defaultRoles: ["admin", "manager", "leader", "mkt", "sale", "sup_leader"],
  },
  {
    code: "payslip",
    href: "/attendance",
    label: "Phiếu lương",
    icon: "payslip",
    // Mở từ nút "Phiếu lương" ở trang Chấm công (user 2026-11-14), không đặt trên menu trái.
    hideInNav: true,
    defaultRoles: ["admin", "manager", "leader", "mkt", "sale", "sup_leader", "accounting", "order_staff", "shuttle_staff", "media_staff", "recruitment_staff"],
  },
  {
    code: "sales-entry",
    href: "/sales-entry",
    label: "Nhập DS/Thưởng",
    icon: "salesEntry",
    // Yêu cầu trực tiếp người dùng (2026-07-27): Sale tự nhập doanh số cho
    // chính mình; Leader/Quản lý/Admin/Kế toán giữ nguyên như trước. Phạm
    // vi xem/sửa chi tiết theo vai trò (Sale: chỉ dòng mình; Leader: cả
    // nhóm; còn lại: toàn bộ) enforce ở backend, không chỉ dừng ở đây.
    defaultRoles: ["admin", "manager", "leader", "sale", "sup_leader", "accounting"],
  },
  {
    code: "order-management",
    href: "/order-management",
    label: "Quản lý đơn hàng",
    icon: "orderManagement",
    defaultRoles: ["admin"],
  },
  { code: "calendar", href: "/calendar", label: "Lịch gọi lại", icon: "calendar", defaultRoles: ["admin", "manager", "leader", "sale", "sup_leader"] },
  { code: "audit-log", href: "/audit-log", label: "Nhật ký", icon: "auditLog", defaultRoles: ["admin", "manager"] },
  { code: "accounts", href: "/accounts", label: "Quản lý tài khoản", icon: "accounts", defaultRoles: ["admin"] },
];

/**
 * Nhóm menu trái (Global UI Redesign 2026-12-26). Chỉ sắp xếp hiển thị — không đổi route/quyền.
 * Module mới chưa xếp nhóm sẽ tự vào nhóm "Khác" ở cuối (layout.tsx), không bị mất khỏi menu.
 */
export const NAV_GROUPS: { label: string; codes: string[] }[] = [
  { label: "Tổng quan", codes: ["dashboard"] },
  { label: "Tuyển dụng", codes: ["candidates", "recruitment-schedule", "shuttle", "order-management", "calendar"] },
  { label: "Truyền thông", codes: ["marketing-hub", "media", "zalo-hub"] },
  { label: "Vận hành", codes: ["reports", "attendance"] },
  { label: "Tài chính", codes: ["accounting", "sales-entry"] },
  { label: "Hệ thống", codes: ["audit-log", "accounts"] },
];
