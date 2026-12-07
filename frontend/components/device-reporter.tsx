"use client";

import { useEffect } from "react";
import { clientApi } from "@/lib/api-client";
import { getDeviceId, isMobileClient, isTouchDevice } from "@/lib/device-info";

const SEEN_KEY = "saram_device_seen";

/**
 * Danh sách thiết bị nhân viên (2026-12-04): mở app trên điện thoại/máy tính
 * bảng thì báo máy chủ ghi máy này cho tài khoản đang đăng nhập. Mỗi tài khoản
 * mỗi máy chỉ báo 1 lần/ngày. Máy tính không báo. Không hiện gì.
 */
export function DeviceReporter({ userId }: { userId: string }) {
  useEffect(() => {
    if (!isMobileClient()) return;
    const deviceId = getDeviceId();
    if (!deviceId) return;
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
    const marker = `${userId}:${today}`;
    try {
      if (localStorage.getItem(SEEN_KEY) === marker) return;
    } catch {
      return;
    }
    void (async () => {
      try {
        await clientApi("/checkin/devices/seen", {
          method: "POST",
          body: JSON.stringify({ device_id: deviceId, is_touch: isTouchDevice() }),
        });
        localStorage.setItem(SEEN_KEY, marker);
      } catch {
        // Lỗi thì lần mở app sau báo lại.
      }
    })();
  }, [userId]);
  return null;
}
