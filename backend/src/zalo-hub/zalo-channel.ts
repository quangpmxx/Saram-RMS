import { Logger } from '@nestjs/common';
import { Client } from 'pg';

/**
 * Zalo Hub (2026-12-08): CRM và tiến trình Zalo (dist/src/zalo-worker.js) chạy riêng, nói chuyện
 * qua pg LISTEN/NOTIFY trên chính cơ sở dữ liệu — không mở cổng mạng nội bộ nào.
 * - CRM → tiến trình Zalo: kênh `zalo_cmd` (đăng nhập QR, gửi tin, gỡ tài khoản).
 * - Tiến trình Zalo → CRM: kênh `zalo_evt` (tin mới, đổi trạng thái tài khoản) để đẩy realtime.
 * Payload chỉ mang id (NOTIFY giới hạn 8000 byte); dữ liệu thật đọc từ DB.
 */
export const ZALO_CMD_CHANNEL = 'zalo_cmd';
export const ZALO_EVT_CHANNEL = 'zalo_evt';

export type ZaloCommand =
  /** qr=false: thử phiên đã lưu trước; qr=true: luôn lấy mã QR mới. */
  | { t: 'login'; accountId: string; qr: boolean }
  | { t: 'send'; messageId: string }
  | { t: 'logout'; accountId: string }
  /** Xin điện thoại đồng bộ tin nhắn cũ (30 ngày) — như Zalo Web. */
  | { t: 'sync'; accountId: string }
  /** Tìm người dùng Zalo theo SĐT để mở hội thoại mới (CRM chờ trả lời `found`). */
  | { t: 'find'; reqId: string; accountId: string; phone: string };

export type ZaloEvent =
  | { t: 'message'; accountId: string; conversationId: string }
  | { t: 'account'; accountId: string }
  | { t: 'found'; reqId: string; conversationId?: string; error?: string };

/** Thư mục ảnh nhân viên gửi từ RMS (đường dẫn tính từ thư mục chạy backend). */
export const ZALO_UPLOAD_SUBDIR = ['private-uploads', 'zalo'];

/** Mã khoá mã hoá phiên Zalo — dùng chung khoá token của MKT Hub / Pancake. */
export const ZALO_SECRET_ENV = 'MARKETING_TOKEN_KEY';

interface RawExecutor {
  $executeRaw(
    query: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<number>;
}

export async function pgNotify(
  prisma: RawExecutor,
  channel: string,
  payload: ZaloCommand | ZaloEvent,
): Promise<void> {
  await prisma.$executeRaw`SELECT pg_notify(${channel}, ${JSON.stringify(payload)})`;
}

/** Bỏ tham số `schema` của Prisma khỏi chuỗi kết nối (thư viện pg không hiểu). */
export function pgConnectionString(url: string): string {
  const [base, query] = url.split('?');
  if (!query) return base;
  const rest = query
    .split('&')
    .filter((p) => p && !p.startsWith('schema='))
    .join('&');
  return rest ? `${base}?${rest}` : base;
}

/** Một kết nối LISTEN riêng, tự nối lại sau 5 giây khi rớt. */
export class PgListener {
  private client: Client | null = null;
  private stopped = false;
  private retry: NodeJS.Timeout | null = null;

  constructor(
    private readonly url: string,
    private readonly channel: string,
    private readonly onPayload: (payload: unknown) => void,
    private readonly logger: Logger,
  ) {}

  async start(): Promise<void> {
    this.stopped = false;
    const client = new Client({
      connectionString: pgConnectionString(this.url),
    });
    this.client = client;
    const reconnect = () => {
      if (this.stopped || this.retry) return;
      this.client = null;
      this.retry = setTimeout(() => {
        this.retry = null;
        this.start().catch((e: unknown) =>
          this.logger.warn(`Nối lại LISTEN ${this.channel} lỗi: ${String(e)}`),
        );
      }, 5000);
      this.retry.unref();
    };
    client.on('notification', (msg) => {
      if (msg.channel !== this.channel || !msg.payload) return;
      try {
        this.onPayload(JSON.parse(msg.payload));
      } catch (e) {
        this.logger.warn(`Bỏ qua thông điệp ${this.channel} lỗi: ${String(e)}`);
      }
    });
    client.on('error', (e) => {
      this.logger.warn(`LISTEN ${this.channel} lỗi: ${e.message}`);
      reconnect();
    });
    client.on('end', reconnect);
    try {
      await client.connect();
      await client.query(`LISTEN ${this.channel}`);
    } catch (e) {
      this.logger.warn(`Không LISTEN được ${this.channel}: ${String(e)}`);
      reconnect();
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.retry) clearTimeout(this.retry);
    const c = this.client;
    this.client = null;
    if (c) await c.end().catch(() => undefined);
  }
}
