"use client";

import { useCan } from "@/lib/capability-context";
import { useRememberedFilters } from "@/lib/remembered-filters";
import { Fragment, useCallback, useEffect, useState } from "react";
import { ApiError, clientApi } from "@/lib/api-client";
import { useSetPageTitle } from "@/lib/page-title-context";
import { useToast } from "@/lib/toast-context";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { Card } from "@/components/ui/card";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { computeDateRange, type DateRangeValue } from "@/lib/date-range";
import { PancakeSection } from "./pancake-section";
import { Pencil } from "lucide-react";

interface AdItem {
  id: string;
  owner: { id: string; full_name: string };
  name: string;
  platform: "facebook" | "tiktok";
  total_spend: number;
  status: "connected" | "error" | "disconnected";
  synced: boolean;
  last_sync_at: string | null;
  last_error: string | null;
  mkt_source: { id: string; name: string } | null;
  account_health: "live" | "unpaid" | "die" | null;
  has_active_campaign: boolean | null;
  /** Số dư còn lại của giới hạn chi tiêu; null = không đặt giới hạn. */
  balance: number | null;
}

/** Số dư giới hạn chi tiêu: dưới 1tr cam, dưới 500k đỏ. */
function BalanceCell({ value }: { value: number | null }) {
  if (value === null) return <span className="text-slate-400">—</span>;
  const cls =
    value < 500_000
      ? "font-semibold text-red-600"
      : value < 1_000_000
        ? "font-medium text-amber-600"
        : "";
  return <span className={cls}>{vnd(value)}</span>;
}
interface CostThresholds {
  green_max: number;
  red_min: number;
}
interface Overview {
  from: string;
  to: string;
  cost_thresholds: CostThresholds | null;
  data_by_owner: Record<string, number>;
  data_total: number;
  total_spend: number;
  has_synced_data: boolean;
  lead_total: number;
  items: AdItem[];
  /** Chi phí mỗi (TKQC, người) — chia theo mã MKT trong tên camp (2026-11-30). */
  spend_splits: SpendSplit[];
  /** Camp chưa có mã trong TKQC dùng chung (đang tính cho người phụ trách). */
  untagged_campaigns: { ad_account_id: string; campaign_name: string; spend: number }[];
}
interface SpendSplit {
  ad_account_id: string;
  person: { id: string; full_name: string };
  spend: number;
}
interface StaffOption {
  id: string;
  full_name: string;
  role: string;
  status: string;
}
interface ConnectResult {
  connected: number;
  skipped: { name: string; reason: string }[];
}

const PLATFORM_LABEL = { facebook: "Facebook", tiktok: "TikTok" } as const;
const STATUS_LABEL = {
  connected: "Đã kết nối",
  error: "Lỗi kết nối",
  disconnected: "Đã gỡ",
} as const;
const vnd = (n: number) => `${Math.round(n).toLocaleString("vi-VN")} ₫`;
const errorText = (e: unknown) =>
  e instanceof ApiError ? e.message : "Có lỗi xảy ra";
const today = () =>
  new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

/**
 * Marketing Hub — bảng tổng quan tài khoản quảng cáo. Chỉ hiển thị chi tiêu thật đã
 * đồng bộ từ Facebook (tài khoản chưa đồng bộ hiện "—"); không có chi phí/data theo nhân viên.
 */
export function MarketingHubClient({
  userId,
  canEdit,
}: {
  role: string;
  userId: string;
  /** Quyền "Chỉnh sửa" module Marketing Hub (không phải "Chỉ xem"). */
  canEdit: boolean;
}) {
  useSetPageTitle("Marketing Hub");
  const toast = useToast();
  // Phân quyền chi tiết (2026-11-07): isAdmin = được đổi người phụ trách / thao tác TKQC người khác.
  const can = useCan();
  const isAdmin = can("mkt.assign_owner");
  const canConfig = can("mkt.config");
  const canConnect = can("mkt.link_own");

  const [date, setDate] = useState<DateRangeValue>(() => ({
    preset: "30d",
    ...computeDateRange("30d"),
  }));
  // "Tối đa" (from/to rỗng) → lấy từ mốc rất sớm đến hôm nay.
  const from = date.from || "2000-01-01";
  const to = date.to || today();
  const [platform, setPlatform] = useState("");
  const [accountId, setAccountId] = useState("");
  const [ownerId, setOwnerId] = useState("");
  // Ghi nhớ bộ lọc khi rời trang rồi quay lại (2026-11-10); đổi state là tự tải lại.
  useRememberedFilters(
    "marketing-hub",
    { date, platform, accountId, ownerId },
    (saved) => {
      setDate(saved.date);
      setPlatform(saved.platform);
      setAccountId(saved.accountId);
      setOwnerId(saved.ownerId);
    },
  );
  const [data, setData] = useState<Overview | null>(null);
  const [allItems, setAllItems] = useState<AdItem[]>([]);
  const [allSplits, setAllSplits] = useState<SpendSplit[]>([]);
  const [showMktCodes, setShowMktCodes] = useState(false);
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showConnect, setShowConnect] = useState(false);
  const [showMktSources, setShowMktSources] = useState(false);
  const [showThresholds, setShowThresholds] = useState(false);
  const [mktSources, setMktSources] = useState<{ id: string; name: string }[]>(
    [],
  );

  const load = useCallback(async () => {
    const q = new URLSearchParams({ from, to });
    if (platform) q.set("platform", platform);
    if (accountId) q.set("ad_account_id", accountId);
    if (ownerId) q.set("owner_id", ownerId);
    try {
      setData(await clientApi<Overview>(`/marketing-hub/overview?${q}`));
    } catch (e) {
      toast.error(errorText(e));
    }
  }, [from, to, platform, accountId, ownerId, toast]);

  useEffect(() => {
    // setTimeout(0): quy ước dự án cho setState đầu effect (react-hooks/set-state-in-effect).
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  // Danh sách đầy đủ (không lọc) để đổ vào ô lọc "Tài khoản" / "Nhân viên".
  useEffect(() => {
    clientApi<Overview>("/marketing-hub/overview")
      .then((r) => {
        setAllItems(r.items);
        setAllSplits(r.spend_splits);
      })
      .catch(() => {});
    if (isAdmin) {
      clientApi<{ items: StaffOption[] }>("/account?page=1&page_size=100")
        .then((r) =>
          setStaff(
            r.items.filter(
              (a) =>
                a.status === "active" &&
                ["admin", "manager", "mkt"].includes(a.role),
            ),
          ),
        )
        .catch(() => {});
    }
  }, [isAdmin]);

  // Danh mục Nguồn MKT cho ô gắn nguồn (Admin); tải lại khi đóng hộp sửa nguồn.
  useEffect(() => {
    if (!canConfig || showMktSources) return;
    clientApi<{ id: string; name: string }[]>("/marketing-hub/mkt-sources")
      .then(setMktSources)
      .catch(() => {});
  }, [canConfig, showMktSources]);

  async function act(id: string, fn: () => Promise<unknown>, okMsg: string) {
    setBusyId(id);
    try {
      await fn();
      toast.success(okMsg);
      await load();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusyId(null);
    }
  }

  // Người phụ trách TKQC + người có chi phí theo mã MKT trong TKQC người khác.
  const owners = [
    ...new Map([
      ...allItems.map((i) => [i.owner.id, i.owner.full_name] as [string, string]),
      ...allSplits.map((s) => [s.person.id, s.person.full_name] as [string, string]),
    ]).entries(),
  ];

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-end gap-1.5 p-2">
        <Field uiSize="xs" label="Ngày" className="w-40">
          <DateRangePicker value={date} onChange={setDate} />
        </Field>
        <Field uiSize="xs" label="Nền tảng" className="w-28">
          <Select
            uiSize="xs"
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
          >
            <option value="">Tất cả</option>
            <option value="facebook">Facebook</option>
            <option value="tiktok">TikTok</option>
          </Select>
        </Field>
        <Field uiSize="xs" label="Tài khoản" className="w-40">
          <Select
            uiSize="xs"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
          >
            <option value="">Tất cả</option>
            {allItems.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field uiSize="xs" label="Nhân viên" className="w-40">
          <Select
            uiSize="xs"
            value={ownerId}
            onChange={(e) => setOwnerId(e.target.value)}
          >
            <option value="">Tất cả</option>
            {owners.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
        {isAdmin && (
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="ml-auto"
            title="Tên chiến dịch có [MÃ] thì chi phí camp tính cho người có mã"
            onClick={() => setShowMktCodes(true)}
          >
            Mã MKT
          </Button>
        )}
        {canConfig && (
          <>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className={isAdmin ? "" : "ml-auto"}
              onClick={() => setShowThresholds(true)}
            >
              Ngưỡng giá số
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => setShowMktSources(true)}
            >
              Nguồn MKT
            </Button>
          </>
        )}
        {canConnect && (
          <>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className={canConfig || isAdmin ? "" : "ml-auto"}
              disabled={busyId === "discover"}
              title="Quét lại token đã liên kết để thêm tài khoản quảng cáo mới"
              onClick={async () => {
                setBusyId("discover");
                try {
                  const r = await clientApi<{
                    added: string[];
                    failedTokens: number;
                  }>("/marketing-hub/ad-accounts/discover", {
                    method: "POST",
                  });
                  if (r.added.length)
                    toast.success(
                      `Đã thêm ${r.added.length} TKQC mới: ${r.added.join(", ")}`,
                    );
                  else toast.success("Không có TKQC mới");
                  if (r.failedTokens)
                    toast.error(
                      `${r.failedTokens} token hết hạn/bị từ chối — hãy Liên kết Facebook lại`,
                    );
                  await load();
                } catch (e) {
                  toast.error(errorText(e));
                } finally {
                  setBusyId(null);
                }
              }}
            >
              {busyId === "discover" ? "Đang quét…" : "Cập nhật TKQC mới"}
            </Button>
            <Button
              type="button"
              size="xs"
              onClick={() => setShowConnect(true)}
            >
              Liên kết Facebook
            </Button>
          </>
        )}
      </Card>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white/80 p-4">
          <p className="text-xs text-slate-500">Tổng chi tiêu quảng cáo</p>
          <p className="text-xl font-semibold text-slate-800">
            {data?.has_synced_data ? vnd(data.total_spend) : "—"}
          </p>
          {data && !data.has_synced_data && (
            <p className="text-xs text-amber-600">
              Chưa có tài khoản nào đồng bộ dữ liệu
            </p>
          )}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white/80 p-4">
          <p className="text-xs text-slate-500">
            Data thu được (toàn công ty, theo ngày up)
          </p>
          <p className="text-xl font-semibold text-slate-800">
            {data ? data.lead_total.toLocaleString("vi-VN") : "—"}
          </p>
        </div>
      </div>

      {data && <EfficiencyTable data={data} />}

      <CampaignDataTable from={from} to={to} ownerId={ownerId} />

      <PancakeSection
        from={from}
        to={to}
        isAdmin={isAdmin}
        canConfig={canConfig}
        canConnect={canConnect}
        canEditNote={canEdit}
        userId={userId}
        staff={staff}
        mktSources={mktSources}
      />

      <h2 className="pt-2 text-sm font-semibold text-slate-700">
        Tài khoản quảng cáo
      </h2>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white/80">
        <table className="w-full text-sm [&_td]:text-center [&_th]:text-center">
          <thead className="bg-slate-700 text-left text-xs font-semibold text-white">
            <tr>
              <th className="px-3 py-2">Nhân viên phụ trách</th>
              <th className="px-3 py-2">Tài khoản quảng cáo</th>
              <th className="px-3 py-2">Loại</th>
              <th className="px-3 py-2">Nguồn MKT</th>
              <th className="px-3 py-2 text-right">Tổng chi tiêu</th>
              <th className="px-3 py-2 text-right">Số dư</th>
              <th className="px-3 py-2">Trạng thái</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {data?.items.map((i) => {
              const mine = isAdmin || i.owner.id === userId;
              const ownerOptions = [
                ...new Map<string, string>([
                  [i.owner.id, i.owner.full_name],
                  ...staff.map((s) => [s.id, s.full_name] as [string, string]),
                ]),
              ];
              return (
                <tr key={i.id} className="border-t border-slate-100">
                  <td className="px-3 py-2">
                    {isAdmin ? (
                      <Select
                        value={i.owner.id}
                        disabled={busyId === i.id}
                        onChange={(e) =>
                          void act(
                            i.id,
                            () =>
                              clientApi(
                                `/marketing-hub/ad-accounts/${i.id}/owner`,
                                {
                                  method: "PATCH",
                                  body: JSON.stringify({
                                    owner_id: e.target.value,
                                  }),
                                },
                              ),
                            "Đã đổi nhân viên phụ trách",
                          )
                        }
                      >
                        {ownerOptions.map(([id, name]) => (
                          <option key={id} value={id}>
                            {name}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      i.owner.full_name
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {i.name}
                    {/* Đổi tên TKQC (user 2026-12-08): người phụ trách hoặc Admin. */}
                    {mine && canConnect && (
                      <button
                        type="button"
                        title="Sửa tên"
                        disabled={busyId === i.id}
                        className="ml-1.5 inline-flex align-middle text-slate-400 hover:text-brand-600 disabled:opacity-50"
                        onClick={() => {
                          const name = window.prompt("Tên tài khoản quảng cáo", i.name)?.trim();
                          if (!name || name === i.name) return;
                          void act(
                            i.id,
                            () =>
                              clientApi(`/marketing-hub/ad-accounts/${i.id}/name`, {
                                method: "PATCH",
                                body: JSON.stringify({ name }),
                              }),
                            "Đã đổi tên",
                          );
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-label="Sửa tên" />
                      </button>
                    )}
                  </td>
                  <td className="px-3 py-2">{PLATFORM_LABEL[i.platform]}</td>
                  <td className="px-3 py-2">
                    {canConfig ? (
                      <Select
                        value={i.mkt_source?.id ?? ""}
                        disabled={busyId === i.id}
                        onChange={(e) =>
                          void act(
                            i.id,
                            () =>
                              clientApi(
                                `/marketing-hub/ad-accounts/${i.id}/mkt-source`,
                                {
                                  method: "PATCH",
                                  body: JSON.stringify({
                                    mkt_source_id: e.target.value || null,
                                  }),
                                },
                              ),
                            "Đã gắn nguồn MKT",
                          )
                        }
                      >
                        <option value="">— Chưa gắn —</option>
                        {mktSources.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      (i.mkt_source?.name ?? (
                        <span className="text-slate-400">Chưa gắn</span>
                      ))
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {i.synced ? vnd(i.total_spend) : "—"}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <BalanceCell value={i.balance} />
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={
                        i.status === "connected"
                          ? "text-emerald-600"
                          : "text-red-600"
                      }
                    >
                      {STATUS_LABEL[i.status]}
                    </span>
                    <div className="text-xs text-slate-400">
                      {i.synced
                        ? `Đồng bộ: ${new Date(i.last_sync_at!).toLocaleString("vi-VN")}`
                        : "Chưa đồng bộ"}
                    </div>
                    {i.last_error && (
                      <div className="text-xs text-red-500">{i.last_error}</div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {mine && canConnect && i.status !== "disconnected" && (
                      <>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={busyId === i.id}
                          onClick={() =>
                            void act(
                              i.id,
                              () =>
                                clientApi(
                                  `/marketing-hub/ad-accounts/${i.id}/sync`,
                                  { method: "POST" },
                                ),
                              "Đã đồng bộ",
                            )
                          }
                        >
                          Đồng bộ
                        </Button>{" "}
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={busyId === i.id}
                          onClick={() => {
                            if (
                              confirm(
                                `Gỡ liên kết "${i.name}"? Token sẽ bị xoá.`,
                              )
                            )
                              void act(
                                i.id,
                                () =>
                                  clientApi(
                                    `/marketing-hub/ad-accounts/${i.id}`,
                                    { method: "DELETE" },
                                  ),
                                "Đã gỡ liên kết",
                              );
                          }}
                        >
                          Gỡ
                        </Button>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
            {data && data.items.length === 0 && (
              <tr>
                <td
                  colSpan={8}
                  className="px-3 py-8 text-center text-slate-400"
                >
                  Chưa có tài khoản quảng cáo nào được liên kết
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {showConnect && (
        <ConnectModal onClose={() => setShowConnect(false)} onDone={load} />
      )}
      {showMktCodes && (
        <MktCodesModal
          onClose={() => {
            setShowMktCodes(false);
            void load();
          }}
        />
      )}
      {showMktSources && (
        <MktSourcesModal onClose={() => setShowMktSources(false)} />
      )}
      {showThresholds && (
        <ThresholdsModal
          initial={data?.cost_thresholds ?? null}
          onClose={() => setShowThresholds(false)}
          onDone={load}
        />
      )}
    </div>
  );
}

const HEALTH = {
  live: { label: "Live ADS", cls: "text-emerald-600" },
  unpaid: { label: "Chưa thanh toán", cls: "text-amber-600" },
  die: { label: "Die ADS", cls: "text-red-600" },
} as const;

/** Giá số ≤ mốc xanh: xanh; > mốc đỏ: đỏ; ở giữa: cam. Chưa đặt ngưỡng: không tô. */
function costClass(cost: number | null, t: CostThresholds | null) {
  if (cost === null || !t) return "";
  if (cost <= t.green_max) return "text-emerald-600 font-medium";
  if (cost > t.red_min) return "text-red-600 font-medium";
  return "text-amber-600 font-medium";
}

/**
 * Bảng Hiệu quả Marketing: nhóm theo nhân viên, mỗi nhân viên có dòng Tổng, cuối bảng dòng Toàn
 * công ty. Chi phí theo spend_splits (2026-11-30): camp có "[MÃ]" tính cho người có mã — kể cả trong
 * TKQC người khác phụ trách; camp không mã tính cho người phụ trách TKQC. Data không tách theo TKQC
 * nên Số data / Giá số chỉ ở dòng Tổng.
 */
function EfficiencyTable({ data }: { data: Overview }) {
  const { cost_thresholds: thresholds } = data;
  const [hideDie, setHideDie] = useState(false);
  const itemById = new Map(data.items.map((i) => [i.id, i]));
  const byPerson = new Map<
    string,
    { person: SpendSplit["person"]; rows: { item: AdItem; spend: number }[] }
  >();
  for (const s of data.spend_splits) {
    const item = itemById.get(s.ad_account_id);
    if (!item) continue;
    const g = byPerson.get(s.person.id) ?? { person: s.person, rows: [] };
    g.rows.push({ item, spend: s.spend });
    byPerson.set(s.person.id, g);
  }
  const groups = [...byPerson.values()].sort((a, b) =>
    a.person.full_name.localeCompare(b.person.full_name, "vi"),
  );
  const summarize = (rows: { item: AdItem; spend: number }[], count: number) => {
    const spend = rows.reduce((s, r) => s + (r.item.synced ? r.spend : 0), 0);
    return { spend, count, cost: count > 0 ? spend / count : null };
  };
  const company = summarize(
    groups.flatMap((g) => g.rows),
    data.data_total,
  );
  const td = "border border-slate-200 px-3 py-2";

  const totalCells = (s: ReturnType<typeof summarize>) => (
    <>
      <td className={`${td} text-right`}>{s.count.toLocaleString("vi-VN")}</td>
      <td className={`${td} text-right`}>{vnd(s.spend)}</td>
      <td className={td} />
      <td className={`${td} text-right ${costClass(s.cost, thresholds)}`}>
        {s.cost === null ? "—" : vnd(s.cost)}
      </td>
      <td className={td} />
      <td className={td} />
    </>
  );

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-700">
          Hiệu quả Marketing
        </h2>
        <Button
          type="button"
          size="xs"
          variant={hideDie ? "secondary" : "outline"}
          onClick={() => setHideDie((v) => !v)}
        >
          {hideDie ? "Hiện tài khoản die ads" : "Ẩn tài khoản die ads"}
        </Button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white/80">
        <table className="w-full border-collapse text-sm [&_td]:text-center [&_th]:text-center">
          <thead className="bg-slate-700 text-xs font-semibold text-white">
            <tr>
              <th className={td}>Nhân viên</th>
              <th className={td}>TKQC</th>
              <th className={td}>Loại TK</th>
              <th className={`${td} text-right`}>Số data</th>
              <th className={`${td} text-right`}>Tổng chi tiêu</th>
              <th className={`${td} text-right`}>Số dư</th>
              <th className={`${td} text-right`}>Giá số</th>
              <th className={td}>Trạng thái camp</th>
              <th className={td}>Trạng thái tài khoản</th>
            </tr>
          </thead>
          <tbody>
            {groups.map(({ person, rows }) => {
              // Ẩn die ads chỉ ẩn dòng TKQC; dòng Tổng vẫn tính đủ (chi tiêu đã tiêu là thật).
              const visible = hideDie
                ? rows.filter((r) => r.item.account_health !== "die")
                : rows;
              return (
                <Fragment key={person.id}>
                  {visible.map(({ item: i, spend }, idx) => {
                    const off = i.status === "disconnected";
                    const othersAccount = i.owner.id !== person.id;
                    return (
                      <tr key={i.id}>
                        {idx === 0 && (
                          <td
                            rowSpan={visible.length + 1}
                            className={`${td} text-center align-middle font-medium`}
                          >
                            {person.full_name}
                          </td>
                        )}
                        <td className={td}>
                          {i.name}
                          {othersAccount && (
                            <span className="block text-xs text-slate-400">
                              TKQC của {i.owner.full_name}
                            </span>
                          )}
                        </td>
                        <td className={td}>{PLATFORM_LABEL[i.platform]}</td>
                        <td className={`${td} text-right`}>
                          {!i.mkt_source && (
                            <span className="text-xs text-amber-600">
                              Chưa gắn nguồn MKT
                            </span>
                          )}
                        </td>
                        <td className={`${td} text-right`}>
                          {i.synced ? vnd(spend) : "—"}
                        </td>
                        <td className={`${td} text-right`}>
                          <BalanceCell value={i.balance} />
                        </td>
                        <td className={td} />
                        <td className={td}>
                          {off || i.has_active_campaign === null ? (
                            "—"
                          ) : i.has_active_campaign ? (
                            <span className="text-emerald-600">
                              Đang hoạt động
                            </span>
                          ) : (
                            <span className="text-slate-500">
                              Dừng hoạt động
                            </span>
                          )}
                        </td>
                        <td className={td}>
                          {off || !i.account_health ? (
                            "—"
                          ) : (
                            <span
                              className={`font-medium ${HEALTH[i.account_health].cls}`}
                            >
                              {HEALTH[i.account_health].label}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="bg-amber-50/70 font-medium">
                    {visible.length === 0 && (
                      <td className={`${td} font-medium`}>
                        {person.full_name}
                      </td>
                    )}
                    <td className={`${td} text-center`} colSpan={2}>
                      Tổng
                    </td>
                    {totalCells(
                      summarize(rows, data.data_by_owner[person.id] ?? 0),
                    )}
                  </tr>
                </Fragment>
              );
            })}
            {groups.length > 0 && (
              <tr className="bg-slate-100 font-semibold">
                <td className={`${td} text-center`} colSpan={3}>
                  Toàn công ty
                </td>
                {totalCells(company)}
              </tr>
            )}
            {groups.length === 0 && (
              <tr>
                <td
                  colSpan={9}
                  className="px-3 py-8 text-center text-slate-400"
                >
                  Chưa có tài khoản quảng cáo nào
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {data.untagged_campaigns.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <p className="font-medium">
            Chiến dịch chưa có mã nhân viên trong TKQC dùng chung (đang tính cho
            người phụ trách TKQC) — đặt tên kiểu “[MÃ] Tên camp”:
          </p>
          <ul className="mt-1 list-disc pl-5">
            {data.untagged_campaigns.map((u) => (
              <li key={`${u.ad_account_id}|${u.campaign_name}`}>
                {u.campaign_name || "(không tên)"} —{" "}
                {itemById.get(u.ad_account_id)?.name ?? ""} · {vnd(u.spend)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Mã MKT của nhân viên (2026-11-30): tên chiến dịch có "[MÃ]" → chi phí camp tính cho người đó. */
function MktCodesModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<
    { id: string; full_name: string; role: string; mkt_code: string | null }[] | null
  >(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    clientApi<NonNullable<typeof rows>>("/marketing-hub/mkt-codes")
      .then((r) => {
        setRows(r);
        setDraft(Object.fromEntries(r.map((x) => [x.id, x.mkt_code ?? ""])));
      })
      .catch((e) => toast.error(errorText(e)));
  }, [toast]);

  async function save() {
    if (!rows) return;
    const changed = rows.filter(
      (r) => (draft[r.id] ?? "").trim().toUpperCase() !== (r.mkt_code ?? ""),
    );
    if (!changed.length) return onClose();
    setBusy(true);
    try {
      await clientApi("/marketing-hub/mkt-codes", {
        method: "PUT",
        body: JSON.stringify({
          items: changed.map((r) => ({
            account_id: r.id,
            mkt_code: draft[r.id]?.trim() || null,
          })),
        }),
      });
      toast.success("Đã lưu mã MKT");
      onClose();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Mã nhân viên MKT"
      description="Đặt tên chiến dịch kiểu “[MÃ] Tên camp” — chi phí camp đó tính cho người có mã, kể cả chạy trong TKQC người khác. Camp không có mã tính cho người phụ trách TKQC."
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Hủy
          </Button>
          <Button type="button" disabled={busy || !rows} onClick={() => void save()}>
            {busy ? "Đang lưu…" : "Lưu"}
          </Button>
        </>
      }
    >
      {!rows ? (
        <p className="text-sm text-slate-500">Đang tải…</p>
      ) : (
        <div className="max-h-96 space-y-1.5 overflow-y-auto">
          {rows.map((r) => (
            <div key={r.id} className="flex items-center gap-2 text-sm">
              <span className="flex-1 truncate">{r.full_name}</span>
              <Input
                uiSize="xs"
                className="w-32! uppercase"
                maxLength={10}
                placeholder="VD: HUONG"
                value={draft[r.id] ?? ""}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, [r.id]: e.target.value }))
                }
              />
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

type CampaignRow = {
  /** TKQC đã liên kết chứa ad set; null = không qua quảng cáo / chưa rõ TKQC. */
  account: { id: string; name: string } | null;
  owner: { id: string; full_name: string };
  /** Dòng data không qua quảng cáo (nhập tay/Excel/website/tự nhắn page). */
  no_ad: boolean;
  adset_id: string | null;
  adset_name: string | null;
  /** Mã quảng cáo — chỉ có khi chưa tra được ad set. */
  ad_id: string | null;
  total: number;
  red: number;
  yellow: number;
  green: number;
  closed: number;
};

type CampaignData = {
  items: CampaignRow[];
  /** Theo TKQC: người xem được bật/tắt không + lỗi đọc trạng thái từ Facebook. */
  accounts: Record<string, { can_toggle: boolean; status_error: string | null }>;
  /** Trạng thái ad set đọc thẳng từ Facebook (chỉ TKQC người xem được bật/tắt). */
  adset_status: Record<
    string,
    { status: string | null; effective_status: string | null }
  >;
  /** Chi tiêu trong kỳ theo ad set / TKQC — Giá số = chi tiêu ÷ số data (2026-11-30). */
  adset_spend: Record<string, number>;
  account_spend: Record<string, number>;
  cost_thresholds: CostThresholds | null;
};

type CampaignGroup = {
  key: string;
  label: string;
  sub: string | null;
  accountId: string | null;
  kind: "account" | "unknown" | "manual";
  rows: CampaignRow[];
};

type CountKey = "total" | "red" | "yellow" | "green" | "closed";

/** Gom theo TKQC; data có quảng cáo nhưng chưa rõ TKQC 1 nhóm; data không qua quảng cáo 1 nhóm cuối. */
function groupCampaignRows(rows: CampaignRow[]): CampaignGroup[] {
  const byKey = new Map<string, CampaignGroup>();
  for (const r of rows) {
    const key = r.no_ad ? "manual" : (r.account?.id ?? "unknown");
    let g = byKey.get(key);
    if (!g) {
      g = r.no_ad
        ? { key, label: "Không qua quảng cáo / nhập tay", sub: null, accountId: null, kind: "manual", rows: [] }
        : r.account
          ? { key, label: r.account.name, sub: r.owner.full_name, accountId: r.account.id, kind: "account", rows: [] }
          : { key, label: "Chưa rõ TKQC (TKQC chưa liên kết / chưa tra được)", sub: null, accountId: null, kind: "unknown", rows: [] };
      byKey.set(key, g);
    }
    g.rows.push(r);
  }
  const order = { account: 0, unknown: 1, manual: 2 };
  return [...byKey.values()].sort(
    (a, b) => order[a.kind] - order[b.kind] || a.label.localeCompare(b.label),
  );
}

/** Công tắc bật/tắt ad set. */
function AdsetSwitch({
  on,
  busy,
  onChange,
}: {
  on: boolean;
  busy: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={busy}
      onClick={onChange}
      title={on ? "Đang bật — bấm để tắt" : "Đang tắt — bấm để bật"}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${on ? "bg-emerald-500" : "bg-slate-300"}`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? "translate-x-4" : "translate-x-0.5"}`}
      />
    </button>
  );
}

/** Trạng thái thực tế khác công tắc (vd chiến dịch đang tắt) → ghi chú nhỏ. */
const EFFECTIVE_NOTE: Record<string, string> = {
  CAMPAIGN_PAUSED: "Chiến dịch đang tắt",
  ADSET_PAUSED: "Đang tắt",
  IN_PROCESS: "Đang xử lý",
  WITH_ISSUES: "Có lỗi",
  DISAPPROVED: "Bị từ chối",
  PENDING_REVIEW: "Đang duyệt",
  PENDING_BILLING_INFO: "Chờ thanh toán",
  ARCHIVED: "Đã lưu trữ",
  DELETED: "Đã xoá",
};

/**
 * Bảng Data theo ad set (2026-11-21): mọi data trong kỳ, gom theo TKQC (bấm để mở danh sách
 * ad set, như bảng Ghi chú theo bài). Cột Đỏ/Vàng/Xanh = số data đang bôi màu đó, Đóng = data đã
 * đóng. Cột Bật/tắt: đổi trạng thái ad set ngay trên Facebook (quyền mkt.toggle_adset).
 */
function CampaignDataTable({
  from,
  to,
  ownerId,
}: {
  from: string;
  to: string;
  ownerId: string;
}) {
  const toast = useToast();
  const [data, setData] = useState<CampaignData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [busyAdset, setBusyAdset] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const q = new URLSearchParams({ from, to });
    if (ownerId) q.set("owner_id", ownerId);
    clientApi<CampaignData>(`/marketing-hub/campaign-data?${q}`)
      .then((r) => {
        if (cancelled) return;
        setData(r);
        setError(null);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(errorText(e));
      })
      .finally(() => {
        if (!cancelled) setRefreshing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [from, to, ownerId, reloadKey]);

  // Làm mới: tra lại ngay tên ad set còn thiếu với Facebook (người chỉ có quyền xem thì bỏ qua bước này),
  // rồi tải lại bảng (kèm trạng thái bật/tắt mới nhất).
  async function refresh() {
    setRefreshing(true);
    await clientApi("/marketing-hub/campaign-data/refresh", { method: "POST" }).catch(() => undefined);
    setReloadKey((k) => k + 1);
  }

  // Bấm là gạt ngay (không hỏi lại — user yêu cầu 2026-11-21); Facebook báo lỗi thì gạt về như cũ.
  async function toggleAdset(adsetId: string, turnOn: boolean) {
    const setStatus = (on: boolean) =>
      setData((d) =>
        d
          ? {
              ...d,
              adset_status: {
                ...d.adset_status,
                [adsetId]: {
                  ...d.adset_status[adsetId],
                  status: on ? "ACTIVE" : "PAUSED",
                },
              },
            }
          : d,
      );
    setStatus(turnOn);
    setBusyAdset(adsetId);
    try {
      await clientApi(`/marketing-hub/adsets/${adsetId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ active: turnOn }),
      });
      toast.success(turnOn ? "Đã bật ad set" : "Đã tắt ad set");
    } catch (e) {
      setStatus(!turnOn);
      toast.error(errorText(e));
    } finally {
      setBusyAdset(null);
    }
  }

  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const td = "border border-slate-200 px-3 py-2";
  const rows = data?.items ?? null;
  const groups = groupCampaignRows(rows ?? []);
  const sumOf = (list: CampaignRow[], key: CountKey) =>
    list.reduce((s, r) => s + r[key], 0);
  const num = (n: number) => n.toLocaleString("vi-VN");
  const countCells = (list: CampaignRow[]) => (
    <>
      <td className={`${td} font-medium`}>{num(sumOf(list, "total"))}</td>
      <td className={`${td} text-red-600`}>{num(sumOf(list, "red"))}</td>
      <td className={`${td} text-amber-600`}>{num(sumOf(list, "yellow"))}</td>
      <td className={`${td} text-emerald-600`}>{num(sumOf(list, "green"))}</td>
      <td className={`${td} text-slate-600`}>{num(sumOf(list, "closed"))}</td>
    </>
  );
  // Giá số = chi tiêu ÷ số data; chưa có chi tiêu (không qua quảng cáo, chưa rõ TKQC, ad set chưa có
  // số theo ad set) → "—". Tô màu theo Ngưỡng giá số như bảng Hiệu quả Marketing.
  const costCell = (spend: number | undefined, count: number) => {
    const cost = spend !== undefined && count > 0 ? spend / count : null;
    return (
      <td
        className={`${td} text-right ${costClass(cost, data?.cost_thresholds ?? null)}`}
        title={spend !== undefined ? `Chi tiêu: ${vnd(spend)}` : undefined}
      >
        {cost === null ? "—" : vnd(cost)}
      </td>
    );
  };
  const groupSpend = (g: CampaignGroup) =>
    g.accountId ? data?.account_spend[g.accountId] : undefined;
  const rowSpend = (g: CampaignGroup, r: CampaignRow) =>
    g.kind === "account" && r.adset_id ? data?.adset_spend[r.adset_id] : undefined;
  const accountGroups = groups.filter((g) => g.kind === "account");
  const totalSpend = accountGroups.reduce((s, g) => s + (groupSpend(g) ?? 0), 0);
  const totalAdData = accountGroups.reduce((s, g) => s + sumOf(g.rows, "total"), 0);

  function rowLabel(g: CampaignGroup, r: CampaignRow) {
    if (g.kind === "manual") return r.owner.full_name;
    const name =
      r.adset_name ??
      (r.adset_id
        ? `Ad set ${r.adset_id}`
        : r.ad_id
          ? `Quảng cáo ${r.ad_id} (chưa tra được ad set)`
          : "Chưa rõ ad set");
    return g.kind === "unknown" ? `${name} · ${r.owner.full_name}` : name;
  }

  function switchCell(g: CampaignGroup, r: CampaignRow) {
    const acc = g.accountId ? data?.accounts[g.accountId] : undefined;
    if (!acc?.can_toggle || !r.adset_id) return null;
    const st = data?.adset_status[r.adset_id];
    if (!st?.status)
      return <span className="text-xs text-slate-400">—</span>;
    const on = st.status === "ACTIVE";
    const note =
      on && st.effective_status && st.effective_status !== "ACTIVE"
        ? EFFECTIVE_NOTE[st.effective_status] ?? st.effective_status
        : null;
    return (
      <div className="flex flex-col items-center gap-0.5">
        <AdsetSwitch
          on={on}
          busy={busyAdset === r.adset_id}
          onChange={() =>
            void toggleAdset(r.adset_id!, !on)
          }
        />
        {note && <span className="text-[10px] text-amber-600">{note}</span>}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-700">Data theo ad set</h2>
        <button
          type="button"
          onClick={refresh}
          disabled={refreshing}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          {refreshing ? "Đang làm mới…" : "↻ Làm mới"}
        </button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white/80">
        <table className="w-full border-collapse text-sm [&_td]:text-center [&_th]:text-center">
          <thead className="bg-slate-700 text-xs font-semibold text-white">
            <tr>
              <th className={td}>Tài khoản QC / Ad set</th>
              <th className={td}>Số lượng Data</th>
              <th className={td}>Đỏ</th>
              <th className={td}>Vàng</th>
              <th className={td}>Xanh</th>
              <th className={td}>Đóng</th>
              <th className={td}>Giá số</th>
              <th className={td}>Bật/tắt</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const isOpen = open.has(g.key);
              const acc = g.accountId ? data?.accounts[g.accountId] : undefined;
              return (
                <Fragment key={g.key}>
                  <tr
                    className="cursor-pointer bg-slate-50 font-medium hover:bg-slate-100"
                    onClick={() => toggle(g.key)}
                  >
                    <td className={`${td} !text-left`}>
                      <span className="inline-block w-4 text-slate-500">
                        {isOpen ? "▾" : "▸"}
                      </span>
                      <span className={g.kind === "account" ? undefined : "italic text-slate-600"}>
                        {g.label}
                      </span>{" "}
                      <span className="text-xs font-normal text-slate-500">
                        ({g.sub ? `${g.sub} · ` : ""}
                        {g.rows.length} {g.kind === "manual" ? "người up" : "dòng"})
                      </span>
                      {acc?.status_error && (
                        <div
                          className="pl-4 text-xs font-normal text-red-600"
                          title={acc.status_error}
                        >
                          Không đọc được trạng thái bật/tắt từ Facebook
                        </div>
                      )}
                    </td>
                    {countCells(g.rows)}
                    {costCell(groupSpend(g), sumOf(g.rows, "total"))}
                    <td className={td} />
                  </tr>
                  {isOpen &&
                    g.rows.map((r) => (
                      <tr key={`${g.key}-${r.owner.id}-${r.adset_id ?? r.ad_id ?? "none"}`}>
                        <td className={`${td} !text-left pl-8`}>
                          <span
                            className={
                              r.adset_name || g.kind === "manual"
                                ? undefined
                                : "text-xs text-slate-400"
                            }
                          >
                            {rowLabel(g, r)}
                          </span>
                        </td>
                        {countCells([r])}
                        {costCell(rowSpend(g, r), r.total)}
                        <td className={td}>{switchCell(g, r)}</td>
                      </tr>
                    ))}
                </Fragment>
              );
            })}
            {rows && rows.length > 0 && (
              <tr className="bg-slate-100 font-semibold">
                <td className={td}>Tổng cộng</td>
                {countCells(rows)}
                {costCell(accountGroups.length ? totalSpend : undefined, totalAdData)}
                <td className={td} />
              </tr>
            )}
            {(rows === null || rows.length === 0) && (
              <tr>
                <td
                  colSpan={8}
                  className="px-3 py-8 text-center text-slate-400"
                >
                  {error ??
                    (rows === null
                      ? "Đang tải..."
                      : "Chưa có data nào trong khoảng này")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Ngưỡng tô màu giá số — chỉ Admin. */
function ThresholdsModal({
  initial,
  onClose,
  onDone,
}: {
  initial: CostThresholds | null;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const toast = useToast();
  const [green, setGreen] = useState(initial ? String(initial.green_max) : "");
  const [red, setRed] = useState(initial ? String(initial.red_min) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const g = Number(green);
  const r = Number(red);
  const valid =
    green !== "" &&
    red !== "" &&
    Number.isInteger(g) &&
    Number.isInteger(r) &&
    g >= 0 &&
    g < r;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await clientApi("/marketing-hub/cost-thresholds", {
        method: "PUT",
        body: JSON.stringify({ green_max: g, red_min: r }),
      });
      toast.success("Đã lưu ngưỡng giá số");
      await onDone();
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Ngưỡng giá số"
      description="Giá số ≤ mốc xanh tô xanh; trên mốc đỏ tô đỏ; ở giữa tô cam. Đơn vị: VNĐ/data."
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Hủy
          </Button>
          <Button
            type="button"
            disabled={busy || !valid}
            onClick={() => void save()}
          >
            {busy ? "Đang lưu..." : "Lưu"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Mốc xanh (giá số thấp, ≤)">
          <Input
            type="number"
            min={0}
            step={1000}
            value={green}
            onChange={(e) => setGreen(e.target.value)}
          />
        </Field>
        <Field label="Mốc đỏ (vượt ngưỡng, >)">
          <Input
            type="number"
            min={0}
            step={1000}
            value={red}
            onChange={(e) => setRed(e.target.value)}
          />
        </Field>
        {green !== "" && red !== "" && !valid && (
          <p className="text-sm text-amber-600">
            Mốc xanh phải nhỏ hơn mốc đỏ (số nguyên ≥ 0)
          </p>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </Modal>
  );
}

interface MktSourceRow {
  id?: string;
  name: string;
}

/** Danh mục Nguồn MKT — chỉ Admin. Sửa trực tiếp, thêm dòng, xoá dòng rồi bấm Lưu. */
function MktSourcesModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<MktSourceRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    clientApi<MktSourceRow[]>("/marketing-hub/mkt-sources")
      .then((r) => setRows(r.length > 0 ? r : [{ name: "" }]))
      .catch((e) => setError(errorText(e)));
  }, []);

  const update = (index: number, name: string) =>
    setRows(
      (prev) => prev?.map((r, i) => (i === index ? { ...r, name } : r)) ?? prev,
    );

  async function save() {
    if (!rows) return;
    setBusy(true);
    setError(null);
    try {
      await clientApi("/marketing-hub/mkt-sources", {
        method: "PUT",
        body: JSON.stringify({ items: rows.filter((r) => r.name.trim()) }),
      });
      toast.success("Đã lưu nguồn MKT");
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Thêm/sửa nguồn MKT"
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Hủy
          </Button>
          <Button
            type="button"
            disabled={busy || !rows}
            onClick={() => void save()}
          >
            {busy ? "Đang lưu..." : "Lưu"}
          </Button>
        </>
      }
    >
      <div className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto pr-1">
        {rows === null && !error && (
          <p className="text-sm text-slate-500">Đang tải...</p>
        )}
        {rows?.map((row, index) => (
          <div key={row.id ?? `new-${index}`} className="flex gap-2">
            <Input
              value={row.name}
              maxLength={100}
              placeholder="Tên nguồn MKT"
              onChange={(e) => update(index, e.target.value)}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                setRows((prev) => prev?.filter((_, i) => i !== index) ?? prev)
              }
            >
              Xoá
            </Button>
          </div>
        ))}
        {rows && (
          <Button
            type="button"
            variant="outline"
            onClick={() => setRows([...rows, { name: "" }])}
          >
            + Thêm nguồn
          </Button>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

function ConnectModal({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ConnectResult | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await clientApi<ConnectResult>(
        "/marketing-hub/ad-accounts/connect",
        {
          method: "POST",
          body: JSON.stringify({
            platform: "facebook",
            access_token: token.trim(),
          }),
        },
      );
      setToken(""); // không giữ token trên giao diện sau khi gửi
      setResult(res);
      await onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Liên kết tài khoản Facebook Ads"
      maxWidth="max-w-lg"
      footer={
        result ? (
          <Button type="button" onClick={onClose}>
            Đóng
          </Button>
        ) : (
          <>
            <Button type="button" variant="outline" onClick={onClose}>
              Hủy
            </Button>
            <Button
              type="button"
              disabled={busy || token.trim().length < 20}
              onClick={() => void submit()}
            >
              {busy ? "Đang kết nối…" : "Liên kết"}
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-2 text-sm">
          <p>
            Đã liên kết <b>{result.connected}</b> tài khoản quảng cáo.
          </p>
          {result.skipped.length > 0 && (
            <ul className="list-disc pl-5 text-amber-700">
              {result.skipped.map((s) => (
                <li key={s.name}>
                  {s.name}: {s.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <Field label="Access token">
            <Input
              type="password"
              autoComplete="off"
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          </Field>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
      )}
    </Modal>
  );
}
