/**
 * Đổi tin nhắn thô của Zalo Web (zca-js TMessage) sang dạng lưu trong RMS — hàm thuần để test.
 * msgType thường gặp: "webchat" (chữ), "chat.photo", "share.file", "chat.sticker",
 * "chat.recommended" (liên kết), "chat.video.msg", "chat.voice", "chat.gif".
 */
export type ZaloMessageKind =
  'text' | 'image' | 'file' | 'sticker' | 'link' | 'other';

export interface MappedZaloMessage {
  kind: ZaloMessageKind;
  text: string | null;
  attachment: Record<string, string | number> | null;
  /** Dòng xem trước ở danh sách hội thoại (≤ 500 ký tự). */
  preview: string;
}

export interface RawZaloMessage {
  msgType?: string;
  content?: unknown;
}

const str = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';

/** Tham số của tin tệp (params là chuỗi JSON: fileSize, fileExt…). */
function parseParams(v: unknown): Record<string, unknown> {
  if (typeof v !== 'string' || !v) return {};
  try {
    const p: unknown = JSON.parse(v);
    return p && typeof p === 'object' ? (p as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function mapZaloMessage(raw: RawZaloMessage): MappedZaloMessage {
  const type = raw.msgType ?? '';
  const c = raw.content;
  if (typeof c === 'string') {
    return {
      kind: 'text',
      text: c,
      attachment: null,
      preview: c.slice(0, 500),
    };
  }
  const o = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
  const title = str(o.title);
  const href = str(o.href);
  const thumb = str(o.thumb);
  if (type === 'chat.photo' || type === 'chat.gif') {
    return {
      kind: 'image',
      text: title || null,
      attachment: { url: href, thumb: thumb || href },
      preview: '[Ảnh]' + (title ? ` ${title}` : ''),
    };
  }
  if (type === 'share.file') {
    const p = parseParams(o.params);
    const size = Number(p.fileSize) || 0;
    return {
      kind: 'file',
      text: null,
      attachment: { url: href, name: title || 'Tệp', size },
      preview: `[Tệp] ${title || ''}`.trim(),
    };
  }
  if (type === 'chat.sticker') {
    return {
      kind: 'sticker',
      text: null,
      attachment: null,
      preview: '[Sticker]',
    };
  }
  if (type === 'chat.recommended' || (href && title)) {
    return {
      kind: 'link',
      text: title || href,
      attachment: href ? { url: href, thumb } : null,
      preview: `[Liên kết] ${title || href}`.slice(0, 500),
    };
  }
  const label =
    type === 'chat.voice'
      ? '[Tin nhắn thoại — mở Zalo trên điện thoại để nghe]'
      : type === 'chat.video.msg'
        ? '[Video — mở Zalo trên điện thoại để xem]'
        : '[Tin nhắn chưa hiển thị được trong RMS]';
  return {
    kind: 'other',
    text: label,
    attachment: href ? { url: href } : null,
    preview: label,
  };
}
