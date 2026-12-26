"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Inbox, Search, SlidersHorizontal, X } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Bộ khung giao diện dùng chung cho Quản lý đơn hàng (thiết kế lại 2026-12-26, user: "khó dùng,
 * làm lại cho đẹp, dễ dùng"). Kiểu bảng/thanh công cụ gọn như Notion/Airtable: thanh công cụ 1
 * hàng (ô tìm + ô chọn dạng viên thuốc + nút Bộ lọc), bảng thoáng không kẻ dọc, ngăn chi tiết
 * trượt từ phải.
 */

// ===================== Bảng =====================
export type GridCol = {
  key: string;
  label: string;
  /** Giải thích khi rê chuột (dùng cho chữ viết tắt). */
  title?: string;
  align?: "left" | "right" | "center";
  /** Bề rộng px — bắt buộc với cột dính trái. */
  width?: number;
  /** Cộng dồn ở dòng Tổng. */
  sum?: boolean;
  /** Giữ nguyên chữ hoa/thường của nhãn (vd. tên đơn hàng). */
  keepCase?: boolean;
};

export type GridGroup = {
  /** Có nhãn → hiện thêm 1 hàng tiêu đề nhóm phía trên. */
  label?: string;
  /** Vạch màu trên đầu nhóm để phân biệt. */
  tone?: "slate" | "sky" | "emerald" | "amber" | "rose" | "violet";
  cols: GridCol[];
};

export type GridRow = { id: string; cells: Record<string, ReactNode>; values?: Record<string, number> };

const TONE_BAR: Record<NonNullable<GridGroup["tone"]>, string> = {
  slate: "border-t-slate-300",
  sky: "border-t-sky-400",
  emerald: "border-t-emerald-400",
  amber: "border-t-amber-400",
  rose: "border-t-rose-400",
  violet: "border-t-violet-400",
};

const LEAD_WIDTH = 44;

function alignClass(align?: GridCol["align"]) {
  return align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left";
}

export function formatNumber(value: number, digits = 2) {
  return value.toLocaleString("vi-VN", { maximumFractionDigits: digits });
}

export function OrderGrid({
  groups,
  rows,
  stickyCols = 0,
  showIndex = false,
  footerLabel = "Tổng",
  showFooter = true,
  emptyTitle = "Chưa có dữ liệu",
  emptyDescription,
  emptyAction,
  leading,
  onRowClick,
}: {
  groups: GridGroup[];
  rows: GridRow[];
  /** Số cột đầu (không tính cột đầu dòng) dính trái khi cuộn ngang. */
  stickyCols?: number;
  showIndex?: boolean;
  footerLabel?: string;
  showFooter?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  /** Ô đầu dòng tuỳ biến (vd. ô chọn). */
  leading?: { header: ReactNode; cell: (row: GridRow) => ReactNode };
  onRowClick?: (row: GridRow) => void;
}) {
  const cols = groups.flatMap((g, gi) => g.cols.map((c, ci) => ({ ...c, groupStart: gi > 0 && ci === 0 })));
  const hasGroupRow = groups.some((g) => g.label);
  const hasLead = showIndex || !!leading;

  const stickyLeft: number[] = [];
  let acc = hasLead ? LEAD_WIDTH : 0;
  cols.forEach((c, i) => {
    if (i < stickyCols) {
      stickyLeft[i] = acc;
      acc += c.width ?? 140;
    }
  });
  const lastSticky = stickyCols - 1;

  const totals: Record<string, number> = {};
  for (const c of cols) if (c.sum) totals[c.key] = rows.reduce((s, r) => s + (r.values?.[c.key] ?? 0), 0);

  const sizeStyle = (i: number) => {
    const w = cols[i].width;
    if (i < stickyCols) return { left: stickyLeft[i], width: w, minWidth: w, maxWidth: w };
    return w ? { minWidth: w } : undefined;
  };
  const stickyCls = (i: number, bg: string) =>
    i < stickyCols ? cn("sticky z-10", bg, i === lastSticky && "shadow-[inset_-1px_0_0_var(--ui-border)]") : "";
  const sep = (i: number) => (cols[i].groupStart ? "border-l border-l-slate-200" : "");

  const th = "h-9 border-b border-slate-200 bg-slate-50 px-3 text-[11px] font-semibold tracking-wide whitespace-nowrap text-slate-500 uppercase";
  const td = "h-11 border-b border-slate-100 px-3 text-sm whitespace-nowrap text-slate-700";

  return (
    <div className="relative max-h-[calc(100vh-19rem)] min-h-[20rem] overflow-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full border-separate border-spacing-0">
        <thead className="sticky top-0 z-20">
          {hasGroupRow && (
            <tr>
              {hasLead && <th className={cn(th, "sticky left-0 z-10 h-7 border-b-0")} style={{ width: LEAD_WIDTH, minWidth: LEAD_WIDTH }} />}
              {groups.map((g, gi) => (
                <th
                  key={`g${gi}`}
                  colSpan={g.cols.length}
                  className={cn(
                    "h-7 border-b-0 bg-slate-50 px-3 text-center text-[11px] font-semibold whitespace-nowrap text-slate-600",
                    g.label && cn("border-t-2", TONE_BAR[g.tone ?? "slate"]),
                    gi > 0 && "border-l border-l-slate-200",
                    // nhóm không nhãn ở cột dính: giữ nền khi cuộn ngang
                    gi === 0 && stickyCols > 0 && "sticky z-10",
                  )}
                  style={gi === 0 && stickyCols > 0 ? { left: hasLead ? LEAD_WIDTH : 0 } : undefined}
                >
                  {g.label ?? ""}
                </th>
              ))}
            </tr>
          )}
          <tr>
            {hasLead && (
              <th className={cn(th, "sticky left-0 z-10 text-center")} style={{ width: LEAD_WIDTH, minWidth: LEAD_WIDTH }}>
                {leading ? leading.header : "#"}
              </th>
            )}
            {cols.map((c, i) => (
              <th
                key={c.key}
                title={c.title}
                style={sizeStyle(i)}
                className={cn(th, alignClass(c.align), sep(i), stickyCls(i, "bg-slate-50"), c.keepCase && "tracking-normal normal-case", c.title && "cursor-help underline decoration-slate-300 decoration-dotted underline-offset-4")}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={cols.length + (hasLead ? 1 : 0)} className="p-0">
                <div className="sticky left-0 flex w-[min(100%,calc(100vw-22rem))] flex-col items-center gap-2 px-6 py-16 text-center">
                  <span className="flex size-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                    <Inbox className="size-6" strokeWidth={1.5} />
                  </span>
                  <p className="mt-1 text-sm font-semibold text-slate-800">{emptyTitle}</p>
                  {emptyDescription && <p className="max-w-sm text-xs leading-relaxed text-slate-500">{emptyDescription}</p>}
                  {emptyAction && <div className="mt-2">{emptyAction}</div>}
                </div>
              </td>
            </tr>
          )}
          {rows.map((row, ri) => (
            <tr
              key={row.id}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={cn("group", onRowClick && "cursor-pointer")}
            >
              {hasLead && (
                <td
                  className={cn(td, "sticky left-0 z-10 bg-white text-center text-xs text-slate-400 group-hover:bg-slate-50")}
                  onClick={leading ? (e) => e.stopPropagation() : undefined}
                >
                  {leading ? leading.cell(row) : ri + 1}
                </td>
              )}
              {cols.map((c, i) => (
                <td
                  key={c.key}
                  style={sizeStyle(i)}
                  className={cn(td, alignClass(c.align), sep(i), c.sum && "tabular-nums", "bg-white group-hover:bg-slate-50", stickyCls(i, ""), i < stickyCols && "truncate")}
                >
                  {row.cells[c.key] ?? ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>

        {showFooter && rows.length > 0 && (
          <tfoot className="sticky bottom-0 z-20">
            <tr>
              {hasLead && <td className={cn(td, "sticky left-0 z-10 border-t border-slate-200 bg-slate-50")} />}
              {cols.map((c, i) => (
                <td
                  key={c.key}
                  style={sizeStyle(i)}
                  className={cn(td, "border-t border-slate-200 bg-slate-50 font-semibold text-slate-900 tabular-nums", alignClass(c.align), sep(i), stickyCls(i, "bg-slate-50"))}
                >
                  {i === 0 ? `${footerLabel} (${rows.length})` : c.sum ? formatNumber(totals[c.key]) : ""}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

// ===================== Thanh công cụ =====================
export function Toolbar({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {children}
      {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const pillBase = "flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 shadow-sm shadow-slate-900/[0.02] transition-colors hover:border-slate-300";

export function SearchBox({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return (
    <label className={cn(pillBase, "w-64 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/15", className)}>
      <Search className="size-3.5 shrink-0 text-slate-400" />
      <input
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-slate-400"
      />
      {value && (
        <button type="button" onClick={() => onChange("")} className="text-slate-400 hover:text-slate-600" aria-label="Xoá">
          <X className="size-3.5" />
        </button>
      )}
    </label>
  );
}

/** Ô chọn dạng viên: "Nhãn: Giá trị ▾" — đang lọc thì tô màu. */
export function PillSelect({
  label,
  value,
  onChange,
  options,
  allLabel = "Tất cả",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  allLabel?: string;
}) {
  const active = value !== "";
  return (
    <label className={cn(pillBase, "relative pr-1.5", active && "border-brand-200 bg-brand-50 text-brand-700")}>
      <span className={active ? "text-brand-600" : "text-slate-400"}>{label}:</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="max-w-40 cursor-pointer bg-transparent font-medium outline-none">
        <option value="">{allLabel}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}

/** Nút ‹ Tháng 12/2026 › */
export function MonthStepper({ month, year, onChange }: { month: number; year: number; onChange: (m: number, y: number) => void }) {
  const step = (d: number) => {
    const t = new Date(year, month - 1 + d, 1);
    onChange(t.getMonth() + 1, t.getFullYear());
  };
  return (
    <div className={cn(pillBase, "gap-0 px-0")}>
      <button type="button" onClick={() => step(-1)} className="flex h-full items-center px-1.5 text-slate-400 hover:text-slate-700" aria-label="Tháng trước">
        <ChevronLeft className="size-4" />
      </button>
      <span className="min-w-24 text-center font-semibold text-slate-800">Tháng {month}/{year}</span>
      <button type="button" onClick={() => step(1)} className="flex h-full items-center px-1.5 text-slate-400 hover:text-slate-700" aria-label="Tháng sau">
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}

export function mondayOf(d: Date) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}
export function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

/** Nút ‹ 21/12 – 27/12/2026 › + "Tuần này". */
export function WeekStepper({ start, onChange }: { start: Date; onChange: (d: Date) => void }) {
  const end = addDays(start, 6);
  const isThisWeek = mondayOf(new Date()).getTime() === start.getTime();
  const short = (d: Date) => `${d.getDate()}/${d.getMonth() + 1}`;
  return (
    <div className="flex items-center gap-1">
      <div className={cn(pillBase, "gap-0 px-0")}>
        <button type="button" onClick={() => onChange(addDays(start, -7))} className="flex h-full items-center px-1.5 text-slate-400 hover:text-slate-700" aria-label="Tuần trước">
          <ChevronLeft className="size-4" />
        </button>
        <span className="min-w-36 text-center font-semibold text-slate-800">
          {short(start)} – {short(end)}/{end.getFullYear()}
        </span>
        <button type="button" onClick={() => onChange(addDays(start, 7))} className="flex h-full items-center px-1.5 text-slate-400 hover:text-slate-700" aria-label="Tuần sau">
          <ChevronRight className="size-4" />
        </button>
      </div>
      {!isThisWeek && (
        <button type="button" onClick={() => onChange(mondayOf(new Date()))} className="h-8 rounded-lg px-2 text-xs font-medium text-brand-700 hover:bg-brand-50">
          Tuần này
        </button>
      )}
    </div>
  );
}

/** Nút "Bộ lọc (n)" mở bảng lọc phụ — để thanh công cụ không bị chật. */
export function FilterPopover({ count, children, onClear }: { count: number; children: ReactNode; onClear: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen(!open)} className={cn(pillBase, count > 0 && "border-brand-200 bg-brand-50 text-brand-700")}>
        <SlidersHorizontal className="size-3.5" />
        Bộ lọc
        {count > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-[10px] leading-4 font-semibold text-white">{count}</span>}
      </button>
      {open && (
        <div className="absolute top-10 left-0 z-40 w-72 rounded-xl border border-slate-200 bg-white p-3 shadow-xl shadow-slate-900/10">
          <div className="flex flex-col gap-3">{children}</div>
          <div className="mt-3 flex justify-between border-t border-slate-100 pt-3">
            <button type="button" onClick={onClear} className="text-xs font-medium text-slate-500 hover:text-slate-800">Xoá bộ lọc</button>
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg bg-brand-600 px-3 py-1 text-xs font-medium text-white hover:bg-brand-700">Xong</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Một dòng trong bảng lọc phụ. */
export function FilterField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="font-medium text-slate-600">{label}</span>
      {children}
    </label>
  );
}
export const filterInputCls = "h-8 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15";

// ===================== Thẻ trạng thái + số liệu =====================
/** Thẻ lọc nhanh theo trạng thái, có số đếm. */
export function StatusTabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number | string; dot?: string }[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors",
              on ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100",
            )}
          >
            {o.dot && <span className={cn("size-1.5 rounded-full", o.dot)} />}
            {o.label}
            {o.count !== undefined && (
              <span className={cn("rounded-md px-1.5 text-[11px] tabular-nums", on ? "bg-white/20" : "bg-slate-100 text-slate-500")}>{o.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Dải số liệu tóm tắt: 1 khung, các ô ngăn bằng vạch. */
export function StatStrip({ items }: { items: { label: string; value: ReactNode; hint?: string; tone?: "slate" | "emerald" | "rose" | "amber" | "brand" }[] }) {
  const tone = { slate: "text-slate-900", emerald: "text-emerald-600", rose: "text-rose-600", amber: "text-amber-600", brand: "text-brand-700" };
  return (
    <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-slate-200 bg-white sm:flex sm:divide-x sm:divide-slate-100">
      {items.map((it) => (
        <div key={it.label} className="flex min-w-0 flex-1 flex-col gap-0.5 px-4 py-3">
          <span className="truncate text-xs text-slate-500">{it.label}</span>
          <span className={cn("text-xl font-semibold tabular-nums", tone[it.tone ?? "slate"])}>{it.value}</span>
          {it.hint && <span className="truncate text-[11px] text-slate-400">{it.hint}</span>}
        </div>
      ))}
    </div>
  );
}

/** Nút chọn 2-3 lựa chọn (Tháng/Tuần...). */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex h-8 items-center rounded-lg bg-slate-100 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            "h-full rounded-md px-3 text-xs font-medium transition-colors",
            value === o.value ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Chú thích chữ viết tắt dưới bảng — đọc được ngay, không phải rê chuột. */
export function Legend({ items }: { items: [string, string][] }) {
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-[11px] text-slate-400">
      {items.map(([k, v]) => (
        <span key={k}>
          <b className="font-semibold text-slate-500">{k}</b> {v}
        </span>
      ))}
    </p>
  );
}

// ===================== Ngăn chi tiết bên phải =====================
export function Drawer({
  title,
  subtitle,
  onClose,
  children,
  footer,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  // Portal ra body: tránh bị khối cha có backdrop-filter nhốt lại (xem ghi chú ở Modal).
  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-slate-900/25" onClick={onClose} />
      <aside className="relative flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
        <header className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="text-base font-semibold text-slate-900">{title}</div>
            {subtitle && <div className="mt-1 text-xs text-slate-500">{subtitle}</div>}
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Đóng">
            <X className="size-4" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex items-center gap-2 border-t border-slate-100 px-5 py-3">{footer}</footer>}
      </aside>
    </div>,
    document.body,
  );
}

/** Một khối thông tin trong ngăn chi tiết: tiêu đề + các dòng Nhãn / Giá trị. */
export function DetailSection({ title, icon, rows }: { title: string; icon?: ReactNode; rows: [string, ReactNode][] }) {
  return (
    <section className="mb-5">
      <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">
        {icon}
        {title}
      </h3>
      <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-start gap-3 px-3 py-2.5 text-sm">
            <dt className="w-36 shrink-0 text-slate-500">{k}</dt>
            <dd className="min-w-0 flex-1 text-slate-900">{v || <span className="text-slate-300">Chưa cập nhật</span>}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
