export interface ZaloAccount {
  id: string;
  label: string;
  zalo_uid: string | null;
  zalo_name: string | null;
  avatar_url: string | null;
  /** pending_qr | connected | disconnected | error */
  status: string;
  last_error: string | null;
  qr_image: string | null;
  connected_at: string | null;
  zalo_phone: string | null;
  friend_count: number | null;
  updated_at: string;
  owner: { id: string; name: string };
  members: { id: string; name: string }[];
  unread_conversations: number;
  waiting_conversations: number;
  inbound_7d: number;
  avg_response_minutes_7d: number | null;
  can_login: boolean;
  /** Đổi biệt danh / gỡ: quản lý Zalo, hoặc chính người phụ trách (zalo.link_own). */
  can_edit: boolean;
}

export interface ZaloLeadRef {
  id: string;
  name: string;
  phone: string;
}

export interface ZaloConversation {
  id: string;
  zalo_account: { id: string; label: string };
  contact: { id: string; name: string; avatar_url: string | null; phone: string | null };
  lead: ZaloLeadRef | null;
  pinned: boolean;
  important: boolean;
  unread_count: number;
  last_message_at: string | null;
  last_message_text: string | null;
  waiting_since: string | null;
}

export interface ZaloMessage {
  id: string;
  direction: "in" | "out";
  kind: string;
  text: string | null;
  attachment: { url: string | null; thumb: string | null; name: string | null; size: number | null; local: boolean } | null;
  status: string;
  error: string | null;
  sent_by: string | null;
  sent_at: string;
}

export interface ZaloLeadSuggestion {
  id: string;
  name: string;
  phone: string;
  created_at: string;
  assigned_to: string | null;
}

export const ZALO_STATUS_LABEL: Record<string, { text: string; className: string }> = {
  connected: { text: "Đang kết nối", className: "bg-emerald-100 text-emerald-700" },
  pending_qr: { text: "Chờ quét QR", className: "bg-amber-100 text-amber-700" },
  disconnected: { text: "Mất kết nối", className: "bg-red-100 text-red-700" },
  error: { text: "Lỗi", className: "bg-red-100 text-red-700" },
};

/** "5 phút", "2 giờ 10 phút", "1 ngày 3 giờ". */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${Math.max(0, Math.round(minutes))} phút`;
  const h = Math.floor(minutes / 60);
  if (h < 24) return `${h} giờ${minutes % 60 ? ` ${Math.round(minutes % 60)} phút` : ""}`;
  const d = Math.floor(h / 24);
  return `${d} ngày${h % 24 ? ` ${h % 24} giờ` : ""}`;
}

/** Giờ tin nhắn: hôm nay → "14:05", khác ngày → "07/12 14:05". */
export function formatMsgTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const hm = d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return hm;
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} ${hm}`;
}
