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

/** Tin đồng bộ từ điện thoại (zca-js syncMessages): msgType là số, tệp/ảnh nằm trong meta.attachs. */
export interface RawSyncedMessage {
  msgType: number;
  content: string;
  meta?: {
    attachs?: {
      type?: string;
      title?: string;
      href?: string;
      thumb?: string;
      params?: string;
    }[];
  };
}

/** msgType số của Zalo: 3 = tin thoại, 5 = video (theo zca-js sendVoice/sendVideo). */
const SYNC_VOICE = 3;
const SYNC_VIDEO = 5;
const IMAGE_URL = /\.(jpe?g|png|gif|webp)(\?|$)/i;

/** Đổi tin đồng bộ sang dạng thô của Zalo Web rồi dùng chung mapZaloMessage. */
export function mapSyncedMessage(m: RawSyncedMessage): MappedZaloMessage {
  if (m.msgType === SYNC_VOICE)
    return mapZaloMessage({ msgType: 'chat.voice', content: {} });
  if (m.msgType === SYNC_VIDEO)
    return mapZaloMessage({ msgType: 'chat.video.msg', content: {} });
  const a = m.meta?.attachs?.[0];
  if (a && (a.href || a.title)) {
    const content = {
      title: a.title ?? '',
      href: a.href ?? '',
      thumb: a.thumb ?? '',
      params: a.params ?? '',
    };
    const type = a.type ?? '';
    if (type.includes('.')) return mapZaloMessage({ msgType: type, content });
    const p = parseParams(a.params);
    if (p.fileSize || p.fileExt)
      return mapZaloMessage({ msgType: 'share.file', content });
    if (IMAGE_URL.test(a.href ?? '') || (!a.title && a.thumb))
      return mapZaloMessage({ msgType: 'chat.photo', content });
    return mapZaloMessage({ msgType: '', content });
  }
  const text = m.content ?? '';
  // Tin không phải chữ: nội dung là chuỗi JSON (ảnh, liên kết, sticker…).
  if (text.startsWith('{')) {
    try {
      const o: unknown = JSON.parse(text);
      if (o && typeof o === 'object') {
        const r = o as Record<string, unknown>;
        if (r.catId != null || r.type === 'sticker')
          return mapZaloMessage({ msgType: 'chat.sticker', content: r });
        const href = str(r.href);
        if (href && IMAGE_URL.test(href) && !str(r.title))
          return mapZaloMessage({ msgType: 'chat.photo', content: r });
        return mapZaloMessage({ msgType: '', content: r });
      }
    } catch {
      /* chữ thường bắt đầu bằng "{" */
    }
  }
  return mapZaloMessage({ msgType: 'webchat', content: text });
}
