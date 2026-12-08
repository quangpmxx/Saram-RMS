"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Cài đặt giao diện Zalo Hub (2026-12-08) — lưu trên máy này (localStorage), không lên máy chủ.
 * Giao diện Sáng/Tối dùng chung cài đặt của cả phần mềm (lib/ui-theme.tsx).
 */
export interface ZaloPrefs {
  /** Danh sách hội thoại: đầy đủ (2 dòng + nhãn) / thu gọn (1 dòng). */
  density: "full" | "compact";
  /** Dán nội dung có cả hình lẫn chữ vào ô nhập. */
  pasteMode: "ask" | "image" | "text" | "both";
  /** Phím gửi tin. */
  sendKey: "enter" | "ctrl-enter";
  /** SHA-256 của mật khẩu khoá màn hình (null = chưa đặt). */
  lockHash: string | null;
  /** Đang khoá. */
  locked: boolean;
}

const KEY = "saram_zalo_prefs";
const EVENT = "saram-zalo-prefs";
const DEFAULTS: ZaloPrefs = { density: "full", pasteMode: "ask", sendKey: "enter", lockHash: null, locked: false };

let cacheRaw: string | null | undefined;
let cacheValue: ZaloPrefs = DEFAULTS;

function read(): ZaloPrefs {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return DEFAULTS;
  }
  if (raw === cacheRaw) return cacheValue;
  cacheRaw = raw;
  try {
    cacheValue = { ...DEFAULTS, ...(raw ? (JSON.parse(raw) as Partial<ZaloPrefs>) : {}) };
  } catch {
    cacheValue = DEFAULTS;
  }
  return cacheValue;
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function useZaloPrefs(): [ZaloPrefs, (patch: Partial<ZaloPrefs>) => void] {
  const prefs = useSyncExternalStore(subscribe, read, () => DEFAULTS);
  const update = useCallback((patch: Partial<ZaloPrefs>) => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...read(), ...patch }));
    } catch {
      /* trình duyệt chặn lưu — bỏ qua */
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [prefs, update];
}

export async function hashPin(pin: string): Promise<string> {
  const data = new TextEncoder().encode(`saram-zalo:${pin}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
