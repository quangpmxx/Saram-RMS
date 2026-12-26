"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Banknote,
  BarChart3,
  Building2,
  CalendarClock,
  ChevronRight,
  ClipboardList,
  Gift,
  HandCoins,
  Megaphone,
  Pencil,
  Plus,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { ApiError, clientApi } from "@/lib/api-client";
import type { ModulePermissionLevel, OrderRecord } from "@/lib/types";
import { shuttleColorStyle } from "@/lib/shuttle-colors";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { ColorPalette } from "@/components/ui/color-palette";
import { ViewOnlyBadge } from "@/components/ui/view-only-badge";
import { useSetPageTitle } from "@/lib/page-title-context";
import { useToast } from "@/lib/toast-context";
import { cn } from "@/lib/cn";
import { DetailSection, Drawer, OrderGrid, PillSelect, SearchBox, StatusTabs, Toolbar, type GridGroup, type GridRow } from "./order-grid";
import { AdvancePanel, HoursReportPanel, WorkHoursPanel, WorkerSalaryPanel } from "./order-panels";

/**
 * Quản lý đơn hàng (2026-12-24 bố cục theo phần mềm tham khảo; 2026-12-26 thiết kế lại vì
 * user thấy khó dùng). Thẻ ngang thay menu trái (đỡ chật cạnh menu chính); danh sách đơn
 * hàng chỉ hiện cột chính, bấm 1 đơn mở ngăn chi tiết bên phải. Tên + màu nền/màu chữ vẫn
 * lưu như trước (dùng chung với Đưa đón, Doanh số, Data lao động). Các trường khác chờ logic.
 */
type TabKey = "orders" | "hours" | "hours-report" | "salary" | "advance";

const TABS: { key: TabKey; label: string; icon: LucideIcon; group: "Vận hành" | "Kế toán" }[] = [
  { key: "orders", label: "Đơn hàng", icon: ClipboardList, group: "Vận hành" },
  { key: "hours", label: "Giờ làm", icon: CalendarClock, group: "Vận hành" },
  { key: "hours-report", label: "Tổng giờ", icon: BarChart3, group: "Vận hành" },
  { key: "salary", label: "Lương công nhân", icon: Banknote, group: "Kế toán" },
  { key: "advance", label: "Tạm ứng", icon: HandCoins, group: "Kế toán" },
];

export function OrderManagementClient({
  permissionLevel,
  initialRecords,
}: {
  permissionLevel: ModulePermissionLevel;
  initialRecords: OrderRecord[];
}) {
  useSetPageTitle("Quản lý đơn hàng");
  const canEdit = permissionLevel === "edit";
  const router = useRouter();
  const [tab, setTab] = useState<TabKey>("orders");
  const [records, setRecords] = useState(initialRecords);

  async function refresh() {
    setRecords(await clientApi<OrderRecord[]>("/order-management"));
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      <nav className="flex items-end gap-1 overflow-x-auto border-b border-slate-200">
        {TABS.map((t, i) => {
          const on = tab === t.key;
          const newGroup = i > 0 && TABS[i - 1].group !== t.group;
          return (
            <div key={t.key} className="flex items-end">
              {newGroup && <span className="mx-2 mb-2.5 h-4 w-px bg-slate-200" />}
              <button
                type="button"
                onClick={() => setTab(t.key)}
                className={cn(
                  "-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 pt-1 pb-2.5 text-sm font-medium whitespace-nowrap transition-colors",
                  on ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800",
                )}
              >
                <t.icon className="size-4" strokeWidth={on ? 2.2 : 1.8} />
                {t.label}
              </button>
            </div>
          );
        })}
        {!canEdit && (
          <div className="mb-2 ml-auto">
            <ViewOnlyBadge />
          </div>
        )}
      </nav>

      {tab === "orders" && <OrdersPanel records={records} canEdit={canEdit} onChanged={refresh} />}
      {tab === "hours" && <WorkHoursPanel orders={records} />}
      {tab === "hours-report" && <HoursReportPanel orders={records} />}
      {tab === "salary" && <WorkerSalaryPanel orders={records} />}
      {tab === "advance" && <AdvancePanel orders={records} />}
    </div>
  );
}

function OrderPill({ record, className }: { record: OrderRecord; className?: string }) {
  const style = shuttleColorStyle(record.color_key, record.text_color_key);
  return (
    <span style={style} className={cn("inline-block max-w-full truncate rounded-md px-2 py-0.5 text-[13px] font-semibold", !style && "bg-slate-100 text-slate-800", className)}>
      {record.name}
    </span>
  );
}

/** Danh sách đơn hàng: cột chính + ngăn chi tiết. */
function OrdersPanel({ records, canEdit, onChanged }: { records: OrderRecord[]; canEdit: boolean; onChanged: () => Promise<void> }) {
  const toast = useToast();
  const [keyword, setKeyword] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "paused" | "ended">("all");
  const [workType, setWorkType] = useState("");
  const [owner, setOwner] = useState("");
  const [detail, setDetail] = useState<OrderRecord | null>(null);
  /** null = đóng; "new" = thêm mới; còn lại = đang sửa đơn đó. */
  const [editing, setEditing] = useState<OrderRecord | "new" | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function handleDelete(record: OrderRecord) {
    if (!window.confirm(`Xóa đơn hàng "${record.name}"? Hành động này không thể hoàn tác.`)) return;
    setDeleting(true);
    try {
      await clientApi(`/order-management/${record.id}`, { method: "DELETE" });
      setDetail(null);
      await onChanged();
      toast.success("Đã xóa đơn hàng");
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Có lỗi xảy ra, không thể xóa");
    } finally {
      setDeleting(false);
    }
  }

  const groups: GridGroup[] = [
    {
      cols: [
        { key: "ten", label: "Đơn hàng", width: 220 },
        { key: "loai", label: "Loại", width: 110 },
        { key: "tinh_trang", label: "Tình trạng", width: 140 },
        { key: "kcn", label: "Khu công nghiệp", width: 150 },
        { key: "quan_ly", label: "Người quản lý", width: 180 },
        { key: "ca", label: "Ca nhận người", width: 120 },
        { key: "chot_luong", label: "Chốt lương", width: 100, align: "center" },
        { key: "uu_dai", label: "Chế độ & ưu đãi", width: 180 },
        { key: "mo", label: "", width: 40, align: "right" },
      ],
    },
  ];

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return q ? records.filter((r) => r.name.toLowerCase().includes(q)) : records;
  }, [records, keyword]);

  const rows: GridRow[] = filtered.map((r) => ({
    id: r.id,
    cells: {
      ten: <OrderPill record={r} />,
      mo: <ChevronRight className="ml-auto size-4 text-slate-300 group-hover:text-slate-500" />,
    },
  }));

  return (
    <div className="flex flex-col gap-3">
      <Toolbar
        actions={
          canEdit && (
            <Button type="button" size="sm" onClick={() => setEditing("new")}>
              <Plus className="size-3.5" strokeWidth={2.5} />
              Thêm đơn hàng
            </Button>
          )
        }
      >
        <SearchBox value={keyword} onChange={setKeyword} placeholder="Tìm tên đơn hàng..." />
        <PillSelect label="Loại" value={workType} onChange={setWorkType} options={[{ value: "official", label: "Chính thức" }, { value: "seasonal", label: "Thời vụ" }]} />
        <PillSelect label="Phụ trách" value={owner} onChange={setOwner} options={[]} />
      </Toolbar>

      <StatusTabs
        value={status}
        onChange={setStatus}
        options={[
          { value: "all", label: "Tất cả", count: records.length },
          { value: "active", label: "Đang thực hiện", count: "–", dot: "bg-emerald-500" },
          { value: "paused", label: "Tạm dừng", count: "–", dot: "bg-amber-500" },
          { value: "ended", label: "Đã kết thúc", count: "–", dot: "bg-slate-400" },
        ]}
      />

      <OrderGrid
        groups={groups}
        rows={rows}
        stickyCols={1}
        showFooter={false}
        onRowClick={(row) => setDetail(records.find((r) => r.id === row.id) ?? null)}
        emptyTitle={keyword ? "Không có đơn hàng khớp từ khoá" : "Chưa có đơn hàng nào"}
        emptyDescription={keyword ? "Thử từ khoá khác." : "Tạo đơn hàng đầu tiên để bắt đầu theo dõi giờ làm và lương công nhân."}
        emptyAction={
          canEdit && !keyword ? (
            <Button type="button" size="sm" onClick={() => setEditing("new")}>
              <Plus className="size-3.5" strokeWidth={2.5} />
              Thêm đơn hàng
            </Button>
          ) : undefined
        }
      />

      {detail && (
        <Drawer
          title={<OrderPill record={detail} className="text-sm" />}
          subtitle={`Tạo ngày ${new Date(detail.created_at).toLocaleDateString("vi-VN")}`}
          onClose={() => setDetail(null)}
          footer={
            canEdit && (
              <>
                <Button type="button" variant="outline" size="sm" disabled={deleting} onClick={() => void handleDelete(detail)}>
                  <Trash2 className="size-3.5 text-rose-500" />
                  Xóa
                </Button>
                <Button type="button" size="sm" className="ml-auto" onClick={() => setEditing(detail)}>
                  <Pencil className="size-3.5" />
                  Sửa tên & màu
                </Button>
              </>
            )
          }
        >
          <DetailSection
            title="Thông tin dự án"
            icon={<Building2 className="size-3.5" />}
            rows={[
              ["Loại dự án", ""],
              ["Tình trạng", ""],
              ["Khu công nghiệp", ""],
              ["Địa chỉ làm việc", ""],
              ["Địa điểm phỏng vấn", ""],
              ["Người quản lý", ""],
              ["SĐT quản lý", ""],
              ["Ca nhận người", ""],
              ["Ngày chốt lương", ""],
            ]}
          />
          <DetailSection
            title="Chế độ cho công nhân"
            icon={<Gift className="size-3.5" />}
            rows={[
              ["Phúc lợi", ""],
              ["Ưu đãi", ""],
              ["Ngày ưu đãi", ""],
            ]}
          />
          <DetailSection
            title="Ưu đãi cho tuyển dụng"
            icon={<Megaphone className="size-3.5" />}
            rows={[
              ["Chính sách", ""],
              ["Ngày áp dụng", ""],
            ]}
          />
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">Các thông tin trên sẽ nhập được khi làm xong phần nghiệp vụ đơn hàng.</p>
        </Drawer>
      )}

      {editing && (
        <OrderFormModal
          record={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (saved) => {
            setEditing(null);
            await onChanged();
            if (saved && detail) setDetail(saved);
          }}
        />
      )}
    </div>
  );
}

/** Thêm / sửa đơn hàng: tên + màu nền + màu chữ (bảng màu chung với Đưa đón), có xem trước. */
function OrderFormModal({
  record,
  onClose,
  onSaved,
}: {
  record: OrderRecord | null;
  onClose: () => void;
  onSaved: (saved: OrderRecord | null) => Promise<void>;
}) {
  const toast = useToast();
  const [name, setName] = useState(record?.name ?? "");
  const [colorKey, setColorKey] = useState<string | null>(record?.color_key ?? null);
  const [textColorKey, setTextColorKey] = useState<string | null>(record?.text_color_key ?? null);
  const [saving, setSaving] = useState(false);

  async function save() {
    const trimmed = name.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      const body = JSON.stringify({ name: trimmed, color_key: colorKey, text_color_key: textColorKey });
      if (record) await clientApi(`/order-management/${record.id}`, { method: "PUT", body });
      else await clientApi("/order-management", { method: "POST", body });
      toast.success(record ? "Đã lưu thay đổi" : "Đã thêm đơn hàng");
      await onSaved(record ? { ...record, name: trimmed, color_key: colorKey, text_color_key: textColorKey } : null);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Có lỗi xảy ra, không thể lưu");
    } finally {
      setSaving(false);
    }
  }

  const preview: OrderRecord = { id: "", created_at: "", name: name.trim() || "Tên đơn hàng", color_key: colorKey, text_color_key: textColorKey };

  return (
    <Modal
      title={record ? "Sửa đơn hàng" : "Thêm đơn hàng"}
      maxWidth="max-w-lg"
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>Hủy</Button>
          <Button type="button" disabled={saving || !name.trim()} onClick={() => void save()}>
            {saving ? "Đang lưu..." : record ? "Lưu" : "Thêm"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Tên đơn hàng">
          <Input value={name} autoFocus placeholder="VD: Blueway TV" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void save()} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <p className="mb-1.5 text-xs font-medium text-slate-700">Màu nền</p>
            <ColorPalette selected={colorKey} onPick={setColorKey} />
          </div>
          <div>
            <p className="mb-1.5 text-xs font-medium text-slate-700">Màu chữ</p>
            <ColorPalette selected={textColorKey} onPick={setTextColorKey} />
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-xl border border-dashed border-slate-200 px-3 py-3">
          <span className="text-xs text-slate-500">Xem trước</span>
          <OrderPill record={preview} />
        </div>
      </div>
    </Modal>
  );
}
