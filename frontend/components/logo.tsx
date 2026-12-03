import Link from "next/link";
import Image from "next/image";
import { cn } from "@/lib/cn";

const MARK_PX = {
  xs: 28,
  sm: 34,
  md: 40,
} as const;

/**
 * Yêu cầu trực tiếp người dùng (2026-07-17): "Ấn vào logo hoặc tên công ty
 * sẽ mở trang chủ dashboard" — thêm prop `href` tùy chọn, bọc nội dung bằng
 * <Link> khi được truyền vào. Không truyền `href` (vd. trang đăng nhập) thì
 * giữ nguyên hành vi cũ, không phải link.
 */
export function Logo({
  size = "md",
  variant = "dark",
  showWordmark = true,
  slogan,
  href,
  className,
}: {
  size?: "xs" | "sm" | "md" | "lg";
  variant?: "dark" | "light";
  showWordmark?: boolean;
  /** Dòng chữ nhỏ hiện dưới tên "Saram Vina" — yêu cầu trực tiếp người dùng (2026-07-24). Chỉ hiện khi showWordmark=true. */
  slogan?: string;
  href?: string;
  className?: string;
}) {
  if (size === "lg") {
    // Kích thước gốc 112px/128px, tăng ~25-29% (yêu cầu tinh chỉnh trang đăng
    // nhập) — "lg" chỉ dùng riêng ở đó, không ảnh hưởng logo sidebar/header.
    const mark = (
      <div className={cn("relative h-24 w-24 sm:h-28 sm:w-28", className)}>
        <Image src="/dai-viet-logo-transparent.png" alt="Đại Việt" fill sizes="112px" className="object-contain" priority />
      </div>
    );
    return href ? <Link href={href}>{mark}</Link> : mark;
  }

  const px = MARK_PX[size];
  const content = (
    <div className={cn("flex items-center gap-2.5", className)}>
      <div
        className="relative shrink-0 overflow-hidden rounded-lg bg-[#ffffff] ring-1 ring-black/5"
        style={{ width: px, height: px }}
      >
        <Image src="/dai-viet-mark.png" alt="Đại Việt" fill sizes={`${px}px`} className="object-contain p-0.5" />
      </div>
      {showWordmark && (
        <div className="flex flex-col leading-tight">
          <span
            className={cn(
              "font-bold tracking-tight",
              size === "md" ? "text-base" : size === "xs" ? "text-[13px]" : "text-sm",
              variant === "light" ? "text-white" : "text-brand-900",
            )}
          >
            Saram Vina - Đại Việt
          </span>
          {slogan && (
            <span
              className={cn(
                "text-[10px] font-medium tracking-wide whitespace-nowrap",
                variant === "light" ? "text-white/60" : "text-brand-900/50",
              )}
            >
              {slogan}
            </span>
          )}
        </div>
      )}
    </div>
  );

  return href ? (
    <Link href={href} className="transition-opacity hover:opacity-80">
      {content}
    </Link>
  ) : (
    content
  );
}
