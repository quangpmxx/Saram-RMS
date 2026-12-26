import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro, Inter } from "next/font/google";
import "./globals.css";
// Giao diện Tối (html.dark) — tự sinh, xem scripts/generate-dark-theme.mjs. Nạp
// riêng ở đây vì @import trong globals.css không được Turbopack (next dev) nạp.
import "./dark-theme.css";

// Font chính Inter (Global UI Redesign 2026-12-26) — next/font tự tải về máy chủ lúc build, không gọi Google khi chạy.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["vietnamese", "latin"],
  display: "swap",
});
// Giữ font cũ riêng cho trang đăng nhập (user: không đổi trang đăng nhập).
const beVietnamPro = Be_Vietnam_Pro({
  variable: "--font-be-vietnam-pro",
  subsets: ["vietnamese", "latin"],
  weight: ["400", "500", "600", "700", "800"],
  preload: false,
});

export const metadata: Metadata = {
  title: "CRM Tuyển dụng — Saram CRM",
  description: "Hệ thống quản lý vận hành và tuyển dụng lao động",
  // Thêm vào màn hình chính (iPhone): logo nền trắng + tên ngắn.
  icons: { apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Saram CRM", statusBarStyle: "default" },
};

/** Điện thoại: dùng được vùng tai thỏ/thanh điều hướng (env(safe-area-inset-*)), màu thanh trạng thái theo header. */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Điện thoại: cố định vừa màn hình, không cho phóng to / thu nhỏ.
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#ffffff",
};

/**
 * Bật sẵn giao diện Tối (nếu tài khoản dùng lần trước chọn Tối) TRƯỚC khi
 * trang hiện ra để không nháy trắng; UiThemeProvider sẽ chỉnh lại đúng theo
 * tài khoản đang đăng nhập ngay sau đó. Trang đăng nhập luôn sáng.
 */
const THEME_BOOT_SCRIPT = `try{if(!location.pathname.startsWith("/login")&&localStorage.getItem("saram_rms_ui_theme")==="dark")document.documentElement.classList.add("dark")}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" className={`${inter.variable} ${beVietnamPro.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-[var(--background)] text-[var(--foreground)]">{children}</body>
    </html>
  );
}
