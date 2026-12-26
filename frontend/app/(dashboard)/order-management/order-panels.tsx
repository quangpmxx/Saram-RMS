"use client";

import { useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import type { OrderRecord } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/form";
import { cn } from "@/lib/cn";
import {
  FilterField,
  FilterPopover,
  Legend,
  MonthStepper,
  OrderGrid,
  PillSelect,
  SearchBox,
  Segmented,
  StatStrip,
  StatusTabs,
  Toolbar,
  WeekStepper,
  filterInputCls,
  mondayOf,
  type GridCol,
  type GridGroup,
} from "./order-grid";

/**
 * Các màn Giờ làm / Tổng giờ / Lương CN / Tạm ứng (2026-12-24, thiết kế lại 2026-12-26).
 * CHƯA có logic: bộ lọc chỉ giữ trạng thái trên trang, bảng trống chờ nối API.
 */

const HOUR_COLS: GridCol[] = [
  { key: "hcn", label: "HCN", title: "Hành chính ngày", align: "right", sum: true },
  { key: "tcn", label: "TCN", title: "Tăng ca ngày", align: "right", sum: true },
  { key: "hcd", label: "HCD", title: "Hành chính đêm", align: "right", sum: true },
  { key: "tcd1", label: "TCD1", title: "Tăng ca đêm 1", align: "right", sum: true },
  { key: "tcd2", label: "TCD2", title: "Tăng ca đêm 2", align: "right", sum: true },
  { key: "cnn", label: "CNN", title: "Chủ nhật ngày", align: "right", sum: true },
  { key: "cnd", label: "CND", title: "Chủ nhật đêm", align: "right", sum: true },
  { key: "le_ngay", label: "Lễ N", title: "Lễ ngày", align: "right", sum: true },
  { key: "le_dem", label: "Lễ Đ", title: "Lễ đêm", align: "right", sum: true },
];
const HOUR_LEGEND: [string, string][] = [
  ["HCN", "Hành chính ngày"],
  ["TCN", "Tăng ca ngày"],
  ["HCD", "Hành chính đêm"],
  ["TCD1/2", "Tăng ca đêm 1/2"],
  ["CNN/CND", "Chủ nhật ngày/đêm"],
  ["Lễ N/Đ", "Lễ ngày/đêm"],
];

const WORK_TYPE_OPTIONS = [
  { value: "official", label: "Chính thức" },
  { value: "seasonal", label: "Thời vụ" },
];

const now = new Date();

function ExportButton() {
  return (
    <Button type="button" variant="outline" size="sm" disabled title="Sẽ có khi nối dữ liệu">
      <FileSpreadsheet className="size-3.5" />
      Xuất Excel
    </Button>
  );
}

function orderOptions(orders: OrderRecord[]) {
  return orders.map((o) => ({ value: o.id, label: o.name }));
}

// ===================== Giờ làm lao động =====================
export function WorkHoursPanel({ orders }: { orders: OrderRecord[] }) {
  const [mode, setMode] = useState<"month" | "week">("month");
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [weekStart, setWeekStart] = useState(() => mondayOf(now));
  const [orderId, setOrderId] = useState("");
  const [keyword, setKeyword] = useState("");
  const [workType, setWorkType] = useState("");
  const [source, setSource] = useState("");
  const [mkt, setMkt] = useState("");
  const [telesale, setTelesale] = useState("");
  const extraCount = [workType, source, mkt, telesale].filter(Boolean).length;

  const infoCols: GridCol[] =
    mode === "month"
      ? [
          { key: "lao_dong", label: "Lao động", width: 200 },
          { key: "don_hang", label: "Đơn hàng", width: 130 },
          { key: "nguon", label: "Nguồn", width: 100 },
          { key: "mkt", label: "MKT", width: 100 },
          { key: "ngay_di_lam", label: "Đi làm", title: "Ngày đi làm", align: "center" },
          { key: "ngay_het_phi", label: "Hết phí", title: "Ngày hết thời hạn tính phí", align: "center" },
          { key: "suat_an", label: "Suất ăn", align: "right", sum: true },
        ]
      : [
          { key: "lao_dong", label: "Lao động", width: 200 },
          { key: "don_hang", label: "Đơn hàng", width: 130 },
          { key: "nguon", label: "Nguồn", width: 100 },
        ];
  const groups: GridGroup[] = [
    { cols: infoCols },
    { label: "Giờ làm (giờ)", tone: "sky", cols: HOUR_COLS },
    { cols: [{ key: "tong", label: "Tổng giờ", align: "right", sum: true, width: 90 }] },
  ];

  return (
    <div className="flex flex-col gap-3">
      <Toolbar actions={<ExportButton />}>
        <Segmented value={mode} onChange={setMode} options={[{ value: "month", label: "Theo tháng" }, { value: "week", label: "Theo tuần" }]} />
        {mode === "month" ? (
          <MonthStepper month={month} year={year} onChange={(m, y) => { setMonth(m); setYear(y); }} />
        ) : (
          <WeekStepper start={weekStart} onChange={setWeekStart} />
        )}
        <SearchBox value={keyword} onChange={setKeyword} placeholder="Tìm mã, họ tên, CCCD..." />
        <PillSelect label="Đơn hàng" value={orderId} onChange={setOrderId} options={orderOptions(orders)} />
        <FilterPopover count={extraCount} onClear={() => { setWorkType(""); setSource(""); setMkt(""); setTelesale(""); }}>
          <FilterField label="Loại hình">
            <select className={filterInputCls} value={workType} onChange={(e) => setWorkType(e.target.value)}>
              <option value="">Tất cả</option>
              {WORK_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </FilterField>
          <FilterField label="Nguồn">
            <input className={filterInputCls} value={source} placeholder="Tất cả" onChange={(e) => setSource(e.target.value)} />
          </FilterField>
          {mode === "month" && (
            <>
              <FilterField label="MKT">
                <input className={filterInputCls} value={mkt} placeholder="Tất cả" onChange={(e) => setMkt(e.target.value)} />
              </FilterField>
              <FilterField label="Thưởng telesale">
                <select className={filterInputCls} value={telesale} onChange={(e) => setTelesale(e.target.value)}>
                  <option value="">Tất cả</option>
                  <option value="yes">Đã thưởng</option>
                  <option value="no">Chưa thưởng</option>
                </select>
              </FilterField>
            </>
          )}
        </FilterPopover>
      </Toolbar>

      <StatStrip
        items={[
          { label: "Lao động có giờ", value: 0 },
          { label: "Tổng giờ", value: 0, tone: "brand" },
          { label: "Hành chính", value: 0, hint: "HCN + HCD" },
          { label: "Tăng ca", value: 0, hint: "TCN + TCD", tone: "amber" },
          { label: "Chủ nhật & lễ", value: 0 },
        ]}
      />

      <OrderGrid
        groups={groups}
        rows={[]}
        stickyCols={1}
        emptyTitle={mode === "month" ? `Chưa có giờ làm tháng ${month}/${year}` : "Chưa có giờ làm trong tuần này"}
        emptyDescription="Giờ làm của từng lao động sẽ hiện ở đây khi nối dữ liệu."
      />
      <Legend items={HOUR_LEGEND} />
    </div>
  );
}

// ===================== Báo cáo tổng giờ =====================
export function HoursReportPanel({ orders }: { orders: OrderRecord[] }) {
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [workType, setWorkType] = useState("");
  const [source, setSource] = useState("");

  const groups: GridGroup[] = [
    { cols: [{ key: "nguon", label: "Nguồn", width: 170 }] },
    {
      label: "Tổng giờ theo đơn hàng",
      tone: "sky",
      cols: orders.map((o) => ({ key: o.id, label: o.name, keepCase: true, align: "right" as const, sum: true, width: 100 })),
    },
    { cols: [{ key: "tong", label: "Tổng cộng", align: "right", sum: true, width: 100 }] },
  ];

  return (
    <div className="flex flex-col gap-3">
      <Toolbar actions={<ExportButton />}>
        <MonthStepper month={month} year={year} onChange={(m, y) => { setMonth(m); setYear(y); }} />
        <SearchBox value={source} onChange={setSource} placeholder="Tìm nguồn..." className="w-52" />
        <PillSelect label="Loại hình" value={workType} onChange={setWorkType} options={WORK_TYPE_OPTIONS} />
      </Toolbar>

      <StatStrip
        items={[
          { label: "Tổng giờ cả tháng", value: 0, tone: "brand" },
          { label: "Số nguồn", value: 0 },
          { label: "Đơn hàng có giờ", value: `0 / ${orders.length}` },
          { label: "Nguồn nhiều giờ nhất", value: "—" },
        ]}
      />

      <OrderGrid
        groups={groups}
        rows={[]}
        stickyCols={1}
        emptyTitle={`Chưa có số liệu tháng ${month}/${year}`}
        emptyDescription="Mỗi dòng là một nguồn lao động, mỗi cột là một đơn hàng — ô giao nhau là tổng giờ làm trong tháng."
      />
    </div>
  );
}

// ===================== Lương công nhân =====================
type SalaryGroupKey = "hours" | "pay" | "allowance" | "deduction" | "bank";
const SALARY_GROUP_LABEL: Record<SalaryGroupKey, string> = {
  hours: "Giờ làm",
  pay: "Lương theo giờ",
  allowance: "Phụ cấp & thưởng",
  deduction: "Giảm trừ",
  bank: "Thanh toán",
};
const money = (key: string, label: string, title?: string): GridCol => ({ key, label, title, align: "right", sum: true, width: 100 });

export function WorkerSalaryPanel({ orders }: { orders: OrderRecord[] }) {
  const [period, setPeriod] = useState<"month" | "week">("month");
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [weekStart, setWeekStart] = useState(() => mondayOf(now));
  const [orderId, setOrderId] = useState("");
  const [payStatus, setPayStatus] = useState<"all" | "unpaid" | "paid">("all");
  const [keyword, setKeyword] = useState("");
  const [view, setView] = useState<"compact" | "full">("compact");
  const [hidden, setHidden] = useState<SalaryGroupKey[]>([]);

  const person: GridCol[] = [
    { key: "cong_nhan", label: "Công nhân", width: 200 },
    { key: "don_hang", label: "Đơn hàng", width: 130 },
  ];

  // Gọn: chỉ các con số cần nhìn hằng ngày. Đầy đủ: đủ ~50 cột như bảng lương cũ.
  const compact: GridGroup[] = [
    { cols: [...person, { key: "ngay_cong", label: "Ngày công", align: "right", sum: true }, { key: "tong_gio", label: "Tổng giờ", align: "right", sum: true }] },
    {
      label: "Tiền (đ)",
      tone: "emerald",
      cols: [
        money("luong_gio", "Lương giờ làm"),
        money("phu_cap", "Phụ cấp & thưởng"),
        money("tong_luong", "Tổng lương"),
        money("giam_tru", "Giảm trừ"),
        { ...money("thuc_linh", "Thực lĩnh"), width: 110 },
      ],
    },
    { cols: [{ key: "trang_thai", label: "Thanh toán", align: "center", width: 120 }, { key: "ngay_tt", label: "Ngày TT", align: "center" }] },
  ];

  const full: (GridGroup & { key?: SalaryGroupKey })[] = [
    { cols: [...person, { key: "cccd", label: "CCCD", width: 120 }, { key: "nguon", label: "Nguồn", width: 100 }] },
    { key: "hours", label: "Giờ làm", tone: "sky", cols: [...HOUR_COLS.map((c) => ({ ...c, key: `h_${c.key}` })), { key: "ngay_cong", label: "Ngày công", align: "right", sum: true }] },
    {
      key: "pay",
      label: "Lương theo giờ (đ)",
      tone: "emerald",
      cols: [
        money("l_hcn", "HC ngày"),
        money("l_tcn", "TC ngày"),
        money("l_hcd", "HC đêm"),
        money("l_tcd", "TC đêm"),
        money("l_tcd2", "TC đêm 2"),
        money("l_cnn", "CN ngày", "Chủ nhật ngày"),
        money("l_cnd", "CN đêm", "Chủ nhật đêm"),
        money("l_le_ngay", "Lễ ngày"),
        money("l_le_dem", "Lễ đêm"),
      ],
    },
    {
      key: "allowance",
      label: "Phụ cấp & thưởng (đ)",
      tone: "violet",
      cols: [
        money("pc_chuyen_can", "Chuyên cần"),
        money("pc_doi_song", "Đời sống"),
        money("pc_tham_nien", "Thâm niên"),
        money("pc_phep_nam", "Phép năm"),
        money("pc_bao_hiem", "Bảo hiểm"),
        money("pc_san_luong", "Sản lượng"),
        money("pc_khac", "Khác"),
        money("pc_thuong", "Thưởng"),
        money("pc_an_ca", "Ăn ca"),
      ],
    },
    { cols: [{ ...money("tong_luong", "Tổng lương"), width: 110 }] },
    {
      key: "deduction",
      label: "Giảm trừ (đ)",
      tone: "rose",
      cols: [
        money("gt_dong_phuc", "Đồng phục"),
        money("gt_bhxh", "BHXH"),
        money("gt_tam_ung", "Tạm ứng"),
        money("gt_vendor", "Trừ vendor", "Khoản trừ của nhà cung ứng"),
        money("gt_phat", "Phạt"),
        money("gt_tam_giu", "Tạm giữ"),
        money("gt_khac", "Khác"),
      ],
    },
    { cols: [{ ...money("thuc_linh", "Thực lĩnh"), width: 110 }] },
    {
      key: "bank",
      label: "Thanh toán",
      tone: "slate",
      cols: [
        { key: "stk", label: "Số tài khoản", width: 130 },
        { key: "ngan_hang", label: "Ngân hàng", width: 110 },
        { key: "ly_do", label: "Lý do chưa TT", width: 170 },
        { key: "ngay_tt", label: "Ngày TT", align: "center" },
      ],
    },
  ];
  const groups = view === "compact" ? compact : full.filter((g) => !g.key || !hidden.includes(g.key));
  const periodText = period === "month" ? `tháng ${month}/${year}` : "tuần này";

  return (
    <div className="flex flex-col gap-3">
      <Toolbar actions={<ExportButton />}>
        <Segmented value={period} onChange={setPeriod} options={[{ value: "month", label: "Lương tháng" }, { value: "week", label: "Lương tuần" }]} />
        {period === "month" ? (
          <MonthStepper month={month} year={year} onChange={(m, y) => { setMonth(m); setYear(y); }} />
        ) : (
          <WeekStepper start={weekStart} onChange={setWeekStart} />
        )}
        <SearchBox value={keyword} onChange={setKeyword} placeholder="Tìm mã CN, họ tên, CCCD..." />
        <PillSelect label="Đơn hàng" value={orderId} onChange={setOrderId} options={orderOptions(orders)} />
      </Toolbar>

      <StatStrip
        items={[
          { label: "Công nhân", value: 0 },
          { label: "Tổng lương", value: "0 đ" },
          { label: "Giảm trừ", value: "0 đ", tone: "rose" },
          { label: "Thực lĩnh", value: "0 đ", tone: "emerald" },
          { label: "Chưa thanh toán", value: 0, tone: "amber" },
        ]}
      />

      <div className="flex flex-wrap items-center gap-2">
        <StatusTabs
          value={payStatus}
          onChange={setPayStatus}
          options={[
            { value: "all", label: "Tất cả", count: 0 },
            { value: "unpaid", label: "Chưa thanh toán", count: 0, dot: "bg-amber-500" },
            { value: "paid", label: "Đã thanh toán", count: 0, dot: "bg-emerald-500" },
          ]}
        />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {view === "full" && (
            <div className="flex flex-wrap gap-1">
              {(Object.keys(SALARY_GROUP_LABEL) as SalaryGroupKey[]).map((k) => {
                const on = !hidden.includes(k);
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setHidden(on ? [...hidden, k] : hidden.filter((x) => x !== k))}
                    className={cn(
                      "h-7 rounded-md px-2 text-[11px] font-medium transition-colors",
                      on ? "bg-brand-50 text-brand-700" : "text-slate-400 line-through hover:bg-slate-100",
                    )}
                  >
                    {SALARY_GROUP_LABEL[k]}
                  </button>
                );
              })}
            </div>
          )}
          <Segmented value={view} onChange={setView} options={[{ value: "compact", label: "Gọn" }, { value: "full", label: "Đầy đủ cột" }]} />
        </div>
      </div>

      <OrderGrid
        groups={groups}
        rows={[]}
        stickyCols={1}
        emptyTitle={`Chưa có bảng lương ${periodText}`}
        emptyDescription="Lương = giờ làm × đơn giá của đơn hàng + phụ cấp − giảm trừ (sẽ làm ở phần logic). Chọn “Đầy đủ cột” để xem từng khoản."
      />
      {view === "full" && <Legend items={HOUR_LEGEND} />}
    </div>
  );
}

// ===================== Tạm ứng công nhân =====================
function toInput(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function AdvancePanel({ orders }: { orders: OrderRecord[] }) {
  const [from, setFrom] = useState(toInput(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = useState(toInput(now));
  const [orderId, setOrderId] = useState("");
  const [keyword, setKeyword] = useState("");
  const [status, setStatus] = useState<"all" | "pending" | "approved">("all");

  const groups: GridGroup[] = [
    {
      cols: [
        { key: "ngay_de_nghi", label: "Ngày đề nghị", align: "center", width: 110 },
        { key: "cong_nhan", label: "Công nhân", width: 200 },
        { key: "du_an", label: "Đơn hàng", width: 130 },
        { key: "phu_trach", label: "Phụ trách", width: 130 },
        { key: "so_tien", label: "Số tiền (đ)", align: "right", sum: true, width: 110 },
        { key: "ghi_chu", label: "Ghi chú", width: 200 },
        { key: "ngay_duyet", label: "Ngày duyệt", align: "center", width: 110 },
      ],
    },
    {
      label: "Chuyển khoản",
      tone: "slate",
      cols: [
        { key: "stk", label: "Số tài khoản", width: 140 },
        { key: "ngan_hang", label: "Ngân hàng", width: 120 },
        { key: "chu_tk", label: "Chủ tài khoản", width: 160 },
      ],
    },
  ];

  const dateCls = "h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 shadow-sm outline-none focus:border-brand-500";

  return (
    <div className="flex flex-col gap-3">
      <Toolbar actions={<ExportButton />}>
        <div className="flex items-center gap-1.5 text-xs text-slate-500">
          <input type="date" className={dateCls} value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Từ ngày" />
          <span>→</span>
          <input type="date" className={dateCls} value={to} onChange={(e) => setTo(e.target.value)} aria-label="Đến ngày" />
        </div>
        <SearchBox value={keyword} onChange={setKeyword} placeholder="Tìm mã NS, tên công nhân..." />
        <PillSelect label="Đơn hàng" value={orderId} onChange={setOrderId} options={orderOptions(orders)} />
      </Toolbar>

      <StatStrip
        items={[
          { label: "Số phiếu", value: 0 },
          { label: "Chờ duyệt", value: 0, tone: "amber" },
          { label: "Đã duyệt", value: 0, tone: "emerald" },
          { label: "Tổng tiền tạm ứng", value: "0 đ", tone: "brand" },
        ]}
      />

      <StatusTabs
        value={status}
        onChange={setStatus}
        options={[
          { value: "all", label: "Tất cả", count: 0 },
          { value: "pending", label: "Chờ duyệt", count: 0, dot: "bg-amber-500" },
          { value: "approved", label: "Đã duyệt", count: 0, dot: "bg-emerald-500" },
        ]}
      />

      <OrderGrid
        groups={groups}
        rows={[]}
        stickyCols={0}
        footerLabel="Tổng cộng"
        leading={{ header: <Checkbox aria-label="Chọn tất cả" disabled />, cell: () => <Checkbox /> }}
        emptyTitle="Chưa có phiếu tạm ứng trong khoảng ngày này"
        emptyDescription="Đổi khoảng ngày ở trên để xem các phiếu cũ hơn."
      />
    </div>
  );
}
