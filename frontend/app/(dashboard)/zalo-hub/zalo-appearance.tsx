"use client";

import { useState, type ReactNode } from "react";
import { ClipboardPaste, CornerDownLeft, LayoutList, Lock, SunMoon } from "lucide-react";
import { useUiTheme } from "@/lib/ui-theme";
import { useToast } from "@/lib/toast-context";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Field, Input } from "@/components/ui/form";
import { cn } from "@/lib/cn";
import { hashPin, useZaloPrefs } from "./zalo-prefs";

/** Thẻ "Giao diện" trong Cài đặt Zalo Hub — mọi lựa chọn chỉ lưu trên máy này. */
export function ZaloAppearance() {
  const [prefs, update] = useZaloPrefs();
  const { theme, setTheme, birthdayOverride } = useUiTheme();
  const [pinDialog, setPinDialog] = useState(false);

  return (
    <div className="mx-auto max-w-2xl divide-y divide-slate-200/70 rounded-2xl bg-white px-5 shadow-sm ring-1 ring-slate-200">
      <Section icon={<LayoutList className="size-5" />} title="Hiển thị danh sách hội thoại" hint="Cách hiển thị mỗi dòng ở danh sách hội thoại.">
        <div className="grid grid-cols-2 gap-3">
          <PreviewCard active={prefs.density === "full"} onClick={() => update({ density: "full" })} title="Đầy đủ" hint="Ảnh lớn, tin cuối + nhãn chờ trả lời">
            <div className="flex gap-2">
              <span className="size-8 shrink-0 rounded-full bg-slate-200" />
              <div className="flex-1 space-y-1.5 pt-0.5">
                <div className="h-2 w-3/4 rounded bg-slate-300" />
                <div className="h-2 w-1/2 rounded bg-slate-200" />
                <div className="flex gap-1">
                  <span className="rounded-full bg-amber-100 px-1.5 text-[9px] font-semibold text-amber-700">chờ 5 phút</span>
                  <span className="rounded-full bg-slate-100 px-1.5 text-[9px] text-slate-500">chưa liên kết</span>
                </div>
              </div>
            </div>
          </PreviewCard>
          <PreviewCard active={prefs.density === "compact"} onClick={() => update({ density: "compact" })} title="Thu gọn" hint="1 dòng, thấy nhiều hội thoại hơn">
            <div className="space-y-2">
              {[0, 1].map((i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="size-5 shrink-0 rounded-full bg-slate-200" />
                  <div className="h-2 flex-1 rounded bg-slate-300" />
                  <span className="size-2 rounded-full bg-amber-400" />
                </div>
              ))}
            </div>
          </PreviewCard>
        </div>
      </Section>

      <Section
        icon={<SunMoon className="size-5" />}
        title="Giao diện màu"
        hint={birthdayOverride ? "Hôm nay có sinh nhật nên tạm hiện nền sáng." : "Nền sáng hoặc tối — áp dụng cho cả phần mềm."}
      >
        <Segmented
          value={theme}
          onChange={(v) => void setTheme(v)}
          options={[
            { value: "light", label: "Sáng" },
            { value: "dark", label: "Tối" },
          ]}
        />
      </Section>

      <Section
        icon={<Lock className="size-5" />}
        title="Khoá màn hình"
        hint={prefs.lockHash ? "Đã đặt mật khẩu. Khi khoá, phải nhập mật khẩu mới xem được tin nhắn." : "Chưa thiết lập mật khẩu khoá."}
      >
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setPinDialog(true)}>
            {prefs.lockHash ? "Đổi mật khẩu" : "Tạo mật khẩu"}
          </Button>
          <Button size="sm" variant="secondary" disabled={!prefs.lockHash} onClick={() => update({ locked: true })}>
            Khoá màn hình ngay
          </Button>
          {prefs.lockHash && (
            <Button size="sm" variant="danger" onClick={() => update({ lockHash: null, locked: false })}>
              Bỏ mật khẩu
            </Button>
          )}
        </div>
      </Section>

      <Section icon={<ClipboardPaste className="size-5" />} title="Định dạng dán" hint="Khi dán nội dung có cả hình lẫn chữ vào ô nhập tin nhắn.">
        <Segmented
          value={prefs.pasteMode}
          onChange={(v) => update({ pasteMode: v })}
          options={[
            { value: "ask", label: "Hỏi mỗi lần" },
            { value: "image", label: "Hình" },
            { value: "text", label: "Chữ" },
            { value: "both", label: "Cả hai" },
          ]}
        />
      </Section>

      <Section icon={<CornerDownLeft className="size-5" />} title="Phím gửi tin" hint="Phím còn lại dùng để xuống dòng.">
        <Segmented
          value={prefs.sendKey}
          onChange={(v) => update({ sendKey: v })}
          options={[
            { value: "enter", label: "Enter" },
            { value: "ctrl-enter", label: "Ctrl + Enter" },
          ]}
        />
      </Section>

      {pinDialog && <PinDialog hasPin={!!prefs.lockHash} onClose={() => setPinDialog(false)} onSave={(hash) => update({ lockHash: hash })} />}
    </div>
  );
}

function Section({ icon, title, hint, children }: { icon: ReactNode; title: string; hint: string; children: ReactNode }) {
  return (
    <section className="flex gap-3 py-5">
      <span className="mt-0.5 text-slate-500">{icon}</span>
      <div className="min-w-0 flex-1">
        <h3 className="font-semibold text-slate-900">{title}</h3>
        <p className="mb-3 text-sm text-slate-500">{hint}</p>
        {children}
      </div>
    </section>
  );
}

function PreviewCard({
  active,
  onClick,
  title,
  hint,
  children,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-xl p-3 text-left transition",
        active ? "bg-blue-50/60 ring-2 ring-blue-500" : "ring-1 ring-slate-200 hover:ring-slate-300",
      )}
    >
      <div className="mb-3 rounded-lg bg-white p-2.5 shadow-sm ring-1 ring-slate-100">{children}</div>
      <div className={cn("font-semibold", active ? "text-slate-900" : "text-slate-700")}>{title}</div>
      <div className="text-xs text-slate-500">{hint}</div>
    </button>
  );
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            "min-w-20 rounded-lg px-4 py-2 text-sm font-medium transition",
            value === o.value ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function PinDialog({ hasPin, onClose, onSave }: { hasPin: boolean; onClose: () => void; onSave: (hash: string) => void }) {
  const toast = useToast();
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const save = async () => {
    if (!/^\d{4,8}$/.test(pin)) {
      toast.error("Mật khẩu gồm 4–8 chữ số");
      return;
    }
    if (pin !== again) {
      toast.error("Hai lần nhập không khớp");
      return;
    }
    onSave(await hashPin(pin));
    toast.success("Đã lưu mật khẩu khoá màn hình");
    onClose();
  };
  return (
    <Modal
      title={hasPin ? "Đổi mật khẩu khoá màn hình" : "Tạo mật khẩu khoá màn hình"}
      description="Chỉ lưu trên máy này. Quên mật khẩu: đăng xuất rồi đăng nhập lại phần mềm để mở."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Huỷ
          </Button>
          <Button onClick={save}>Lưu</Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Mật khẩu (4–8 chữ số)">
          <Input type="password" inputMode="numeric" autoFocus value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} maxLength={8} />
        </Field>
        <Field label="Nhập lại">
          <Input type="password" inputMode="numeric" value={again} onChange={(e) => setAgain(e.target.value.replace(/\D/g, ""))} maxLength={8} />
        </Field>
      </div>
    </Modal>
  );
}
