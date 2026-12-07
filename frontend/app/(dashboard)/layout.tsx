import Image from "next/image";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { serverApi } from "@/lib/api-server";
import { getMyModulePermissions } from "@/lib/module-permission";
import { type BirthdayToday } from "@/lib/types";
import { MODULE_REGISTRY } from "@/lib/module-registry";
import { Logo } from "@/components/logo";
import { CollapsibleSidebar } from "@/components/collapsible-sidebar";
import { type NavItem } from "@/components/sidebar-nav";
import { MobileMenuButton } from "@/components/mobile-nav";
import { UserMenu } from "@/components/user-menu";
import { NotificationBell } from "@/components/notification-bell";
import { SendNotificationButton } from "@/components/send-notification-button";
import { ClockInButton } from "@/components/clock-in-button";
import { DeviceReporter } from "@/components/device-reporter";
import { VoiceAssistant } from "@/components/voice-assistant";
import { PageTitleProvider, PageTitleSlot } from "@/lib/page-title-context";
import { ToastProvider, ToastSlot } from "@/lib/toast-context";
import { APP_SCROLL_CONTAINER_ID } from "@/lib/app-scroll-container";
import { NavigationTracker } from "@/lib/navigation-history";
import { BirthdayThemeProvider } from "@/lib/birthday-theme-context";
import { UiThemeProvider } from "@/lib/ui-theme";
import { CapabilityProvider } from "@/lib/capability-context";
import { hasCap } from "@/lib/capabilities";
import { BirthdayLayoutBackground } from "@/components/birthday/birthday-layout-background";
import { BirthdayHeaderStrip } from "@/components/birthday/birthday-header-strip";
import { BirthdayHeaderBackground } from "@/components/birthday/birthday-header-background";
import { BirthdayBanner } from "@/components/birthday/birthday-banner";

/**
 * Yêu cầu trực tiếp người dùng (2026-07-16), Mục 0: "Giao diện chúc mừng
 * sinh nhật nhân viên... không làm ảnh hưởng khả năng đọc dữ liệu và thao
 * tác nghiệp vụ." Tải TRƯỚC ở server (cùng lúc với getCurrentUser(), khớp
 * đúng khuôn mẫu session.ts) — lỗi gì cũng ÂM THẦM bỏ qua (trả về null),
 * KHÔNG được làm vỡ cả trang chỉ vì tính năng trang trí này lỗi.
 */
async function getBirthdayToday(): Promise<BirthdayToday | null> {
  try {
    return await serverApi<BirthdayToday>("/birthday/today");
  } catch {
    return null;
  }
}

export default async function DashboardLayout({
  children,
  modal,
}: {
  children: React.ReactNode;
  /** Slot @modal — popup Chi tiết lao động (2026-11-10), xem @modal/(.)candidates/[id]. */
  modal: React.ReactNode;
}) {
  const [user, birthdayToday] = await Promise.all([getCurrentUser(), getBirthdayToday()]);

  if (!user) {
    redirect("/login");
  }
  // Đang dùng mật khẩu mặc định → đổi mật khẩu trước (rà soát 2026-10-30).
  if (user.must_change_password) {
    redirect("/doi-mat-khau");
  }

  // Rà soát phân quyền 2026-10-30: menu hiện ĐỦ mọi mục ("Phân quyền" nằm trong Quản lý tài khoản)
  // với mọi tài khoản; bấm vào trang không có quyền → trang tự chuyển sang
  // /access-denied (requirePageAccess / kiểm tra vai trò ở page.tsx) báo
  // "Bạn không có quyền thao tác với trang này".
  // Mục không có quyền (2026-11-14, yêu cầu user): vẫn hiện nhưng làm mờ + khoá, khỏi phải bấm mới biết.
  // Lỗi lấy quyền (map rỗng) → không khoá mục nào, trang tự chặn như cũ.
  const permissions = await getMyModulePermissions();
  const hasPermissionData = Object.keys(permissions).length > 0;
  const navItems: NavItem[] = MODULE_REGISTRY.filter((item) => !item.hideInNav).map((item) => ({
    href: item.href,
    label: item.label,
    icon: item.icon,
    locked: hasPermissionData && (permissions[item.code] ?? "none") === "none",
  }));

  return (
    <CapabilityProvider capabilities={user.capabilities ?? []}>
    <PageTitleProvider>
      <ToastProvider>
        <BirthdayThemeProvider initialData={birthdayToday}>
          {/* Giao diện Sáng/Tối riêng từng tài khoản; ngày sinh nhật luôn dùng giao diện sinh nhật. */}
          <UiThemeProvider initialTheme={user.ui_theme === "dark" ? "dark" : "light"}>
          <ToastSlot />
          {/* Ghi nhớ trang trước + vị trí cuộn để "Quay lại" về đúng màn hình cũ. */}
          <Suspense fallback={null}>
            <NavigationTracker />
          </Suspense>
          {/* Ghi điện thoại/máy tính bảng nhân viên đang dùng vào danh sách thiết bị. */}
          <DeviceReporter userId={user.id} />
          {/* Tắt trình duyệt rồi mở lại → đăng xuất, bắt đăng nhập lại. */}
          {/*
            Sidebar cố định (yêu cầu tinh chỉnh trang đăng nhập/giao diện):
            từ breakpoint md trở lên, khóa toàn bộ khung ứng dụng đúng bằng chiều
            cao viewport ("md:h-screen md:overflow-hidden") rồi để CHỈ cột nội
            dung bên phải tự cuộn riêng ("md:overflow-y-auto") — <aside> là phần
            tử flex anh em cùng cấp, nằm ngoài vùng cuộn đó nên không bao giờ
            trôi theo khi cuộn trang. Chỉ áp dụng từ md trở lên (khớp đúng
            breakpoint CollapsibleSidebar đã ẩn trên mobile) để tránh lỗi 100vh
            khi thanh địa chỉ trình duyệt di động co giãn.

            Yêu cầu trực tiếp người dùng (2026-07-16, "Giao diện chúc mừng sinh
            nhật nhân viên", Mục 2/3): khối bọc ngoài cùng (nền trang) đổi
            thành BirthdayLayoutBackground (client component, tự đọc
            useBirthdayTheme()) — render ĐÚNG cùng 1 <div> với className y hệt
            trước đây khi không có sinh nhật nào (bg-slate-50), chỉ thêm
            gradient nhẹ + confetti/bóng bay khi có sinh nhật hôm nay.
          */}
          <BirthdayLayoutBackground>
            <CollapsibleSidebar navItems={navItems} />

            <div id={APP_SCROLL_CONTAINER_ID} className="flex min-w-0 flex-1 flex-col md:h-screen md:overflow-y-auto">
              {/*
                Dự án phụ — nâng cấp toàn diện: z-50 — LUÔN LÀ LỚP NỔI CAO NHẤT
                toàn ứng dụng (yêu cầu trực tiếp người dùng: "thanh header này
                luôn để làm lớp đầu tiên của trang web"). Mọi phần tử
                sticky/fixed/portal thêm mới ở BẤT KỲ trang nào (bộ lọc dính,
                dropdown, modal...) PHẢI dùng z-index THẤP HƠN z-50 — hiện tại
                giá trị lớn nhất còn lại trong codebase là z-40
                (notification-bell.tsx, danh sách toast).
              */}
              <BirthdayHeaderBackground>
                <BirthdayHeaderStrip />
                {/* UI Polish — tinh chỉnh mật độ hiển thị: py-2.5 → py-1.5 (giảm ~28% chiều
                    cao header khi cộng với avatar/font thu nhỏ trong UserMenu). */}
                <div className="flex items-center justify-between gap-2 px-3 py-1.5 md:gap-3 md:px-5 md:py-1">
                  <div className="flex shrink-0 items-center gap-1 md:hidden">
                    <MobileMenuButton navItems={navItems} />
                    <Logo size="sm" showWordmark={false} href="/" />
                  </div>
                  <div className="hidden md:block">
                    <PageTitleSlot />
                  </div>
                  <BirthdayBanner currentAccountId={user.id} />
                  <div className="ml-auto flex shrink-0 items-center gap-2 md:gap-3">
                    {hasCap(user, "notification.send") && <SendNotificationButton />}
                    {/* Dự án phụ — nâng cấp toàn diện: nút "Chấm công" — mọi vai trò TRỪ Admin/Quản lý (yêu cầu trực tiếp người dùng), placeholder giao diện. */}
                    {user.role !== "admin" && user.role !== "manager" && <ClockInButton />}
                    <NotificationBell userId={user.id} />
                    <UserMenu user={user} />
                  </div>
                </div>
              </BirthdayHeaderBackground>
              {/* pt-1.5: hàng đầu mỗi trang (thường là thanh tab) cách header ~6px — yêu cầu người dùng 2026-11-23, áp dụng mọi trang. */}
              <main className="relative flex-1 px-3 pt-1.5 pb-3 sm:px-4 sm:pb-4 md:px-6 md:pb-6">
                {/* Điện thoại: header không còn chỗ cho tiêu đề trang → hiện ngay đầu nội dung. */}
                <div className="relative z-10 mb-2 empty:hidden md:hidden">
                  <PageTitleSlot />
                </div>
                {/* Nền mờ logo công ty — yêu cầu trực tiếp người dùng (2026-07-14):
                    đã áp dụng riêng cho Dashboard trước, nay chuyển lên layout dùng
                    chung để áp dụng cho MỌI trang module ("áp dụng nền logo này cho
                    tất cả các trang module khác đi"). Đã tách nền trắng khỏi
                    public/saram-logo.jpg (xem public/saram-logo-transparent.png).
                    "sticky top-0 h-screen" + "-mb-[100vh]" để logo luôn dính giữa
                    khung nhìn hiện tại kể cả khi cuộn (absolute inset-0 sẽ canh
                    giữa theo toàn bộ chiều cao nội dung — với trang dài sẽ bị đẩy
                    xuống dưới màn hình đầu, lỗi thực tế đã gặp). z-0 để luôn nằm
                    dưới nội dung mọi trang (z-10) — mọi trang PHẢI đặt nội dung
                    trong khối z-10 để logo không đè lên (đã bọc sẵn bên dưới).
                    2026-10-29: đổi sang logo Đại Việt (assets/2.jpg, đã tách nền →
                    public/dai-viet-logo-transparent.png) theo yêu cầu người dùng. */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none sticky top-0 z-0 -mb-[100vh] flex h-screen items-center justify-center overflow-hidden"
                >
                  <Image
                    src="/dai-viet-logo-transparent.png"
                    alt=""
                    width={800}
                    height={835}
                    priority
                    className="app-watermark w-[380px] opacity-[0.07] select-none sm:w-[460px]"
                  />
                </div>
                <div className="relative z-10">
                  {children}
                </div>
              </main>
            </div>

          </BirthdayLayoutBackground>
          {/* Ngoài khung cuộn/nội dung để popup đè được cả header (z-50). */}
          {modal}
          {/* Trợ lý giọng nói (2026-11-25): nút nổi góc phải dưới, tự ẩn khi không có quyền voice.assistant. */}
          {/* Mục "Trợ lý AI" ở Phân quyền (2026-11-25); lỗi lấy quyền → vẫn hiện, máy chủ tự chặn. */}
          <VoiceAssistant
            userName={user.full_name}
            enabled={!hasPermissionData || (permissions["ai-assistant"] ?? "none") !== "none"}
          />
          </UiThemeProvider>
        </BirthdayThemeProvider>
      </ToastProvider>
    </PageTitleProvider>
    </CapabilityProvider>
  );
}
