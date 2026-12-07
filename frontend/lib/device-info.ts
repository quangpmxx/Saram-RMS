/**
 * Thông tin máy đang dùng (2026-12-04) — cho Check in chỉ bằng điện thoại và
 * danh sách thiết bị của nhân viên.
 */

/**
 * Mã thiết bị (2026-11-30): trình duyệt tự tạo 1 mã ngẫu nhiên và nhớ lại (giữ
 * cả khi đăng xuất/đổi tài khoản) — 2 người cùng mã = cùng 1 máy.
 */
const DEVICE_ID_KEY = "saram_device_id";
export function getDeviceId(): string | undefined {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id || !/^[A-Za-z0-9-]{8,64}$/.test(id)) {
      id = crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return undefined;
  }
}

/** Màn hình cảm ứng — iPad đời mới báo mình là máy Mac, cần cờ này để nhận ra. */
export function isTouchDevice(): boolean {
  return typeof navigator !== "undefined" && navigator.maxTouchPoints > 1;
}

/** Điện thoại/máy tính bảng? (khớp resolveMobileDevice ở backend user-agent.util.ts) */
export function isMobileClient(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  if (/iPhone|iPad|Android/i.test(ua)) return true;
  return /Mac OS X/i.test(ua) && isTouchDevice();
}

