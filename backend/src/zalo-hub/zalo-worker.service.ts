import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readFile } from 'fs/promises';
import { join } from 'path';
import {
  CloseReason,
  LoginQRCallbackEventType,
  SyncDeviceStatus,
  ThreadType,
  Zalo,
  type API,
  type Credentials,
  type DeliveredMessage,
  type Message,
  type SeenMessage,
  type SyncedMessage,
  type Undo,
} from 'zca-js';
import { PrismaService } from '../prisma/prisma.service';
import { decryptToken, encryptToken } from '../marketing-hub/token-crypto';
import { normalizePhone } from '../pancake/pancake.util';
import {
  PgListener,
  ZALO_CMD_CHANNEL,
  ZALO_EVT_CHANNEL,
  ZALO_SECRET_ENV,
  ZALO_UPLOAD_SUBDIR,
  pgNotify,
  type ZaloCommand,
  type ZaloEvent,
} from './zalo-channel';
import {
  mapSyncedMessage,
  mapZaloMessage,
  type MappedZaloMessage,
} from './zalo-message-map';

interface Session {
  api: API;
  zalo: Zalo;
}

const ZALO_OPTIONS = { selfListen: true, checkUpdate: false, logging: false };
/** Tin RMS gửi còn chờ mã tin Zalo: bản sao Zalo trả về trong khoảng này coi là cùng một tin. */
const ECHO_WINDOW_MS = 5 * 60 * 1000;
/** Đồng bộ tin cũ từ điện thoại: lấy tin trong bao nhiêu ngày gần nhất (user chốt 2026-12-12). */
const SYNC_DAYS = 30;

/**
 * Zalo Hub (2026-12-08): tiến trình RIÊNG (dist/src/zalo-worker.js, PM2 "saram-zalo") giữ kết nối
 * Zalo Web của mọi tài khoản. Tách khỏi backend để deploy/khởi động lại CRM không làm rớt Zalo
 * và để một tài khoản lỗi không kéo CRM theo. Chỉ làm đúng việc nhân viên bấm (đăng nhập QR,
 * gửi từng tin) + ghi tin đến — không gửi hàng loạt, không tự kết bạn.
 */
@Injectable()
export class ZaloWorkerService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger('ZaloWorker');
  private readonly sessions = new Map<string, Session>();
  /** Tài khoản đang trong quá trình đăng nhập — tránh chạy 2 lần song song. */
  private readonly loggingIn = new Set<string>();
  /** Huỷ lượt chờ quét QR đang mở của từng tài khoản. */
  private readonly qrAbort = new Map<string, () => unknown>();
  private listener: PgListener | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.listener = new PgListener(
      this.config.getOrThrow<string>('DATABASE_URL'),
      ZALO_CMD_CHANNEL,
      (p) => void this.handleCommand(p as ZaloCommand),
      this.logger,
    );
    await this.listener.start();
    // Khôi phục mọi tài khoản đã có phiên (sau khi khởi động lại tiến trình / máy chủ).
    const accounts = await this.prisma.zaloAccount.findMany({
      where: { deletedAt: null, encryptedSession: { not: null } },
      select: { id: true },
    });
    for (const a of accounts) await this.login(a.id, false);
    // Tin RMS xếp hàng lúc tiến trình đang tắt → gửi lại.
    const queued = await this.prisma.zaloMessage.findMany({
      where: { status: 'queued' },
      select: { id: true },
    });
    for (const m of queued) await this.send(m.id);
    this.logger.log(`Đã sẵn sàng (${this.sessions.size} tài khoản kết nối)`);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.listener?.stop();
    for (const s of this.sessions.values()) s.api.listener.stop();
  }

  private async handleCommand(cmd: ZaloCommand): Promise<void> {
    try {
      if (cmd.t === 'login') await this.login(cmd.accountId, cmd.qr);
      else if (cmd.t === 'send') await this.send(cmd.messageId);
      else if (cmd.t === 'logout') this.drop(cmd.accountId);
      else if (cmd.t === 'find') await this.find(cmd);
      else if (cmd.t === 'sync') await this.syncOld(cmd.accountId);
    } catch (e) {
      this.logger.error(`Lệnh ${cmd.t} lỗi: ${errText(e)}`);
    }
  }

  private secret(): string {
    const key = this.config.get<string>(ZALO_SECRET_ENV);
    if (!key || key.length < 32) {
      throw new Error(`Chưa cấu hình ${ZALO_SECRET_ENV} (≥ 32 ký tự)`);
    }
    return key;
  }

  private emit(evt: ZaloEvent): Promise<void> {
    return pgNotify(this.prisma, ZALO_EVT_CHANNEL, evt);
  }

  private async setAccount(
    accountId: string,
    data: Parameters<PrismaService['zaloAccount']['update']>[0]['data'],
  ): Promise<void> {
    await this.prisma.zaloAccount.update({ where: { id: accountId }, data });
    await this.emit({ t: 'account', accountId });
  }

  private drop(accountId: string): void {
    const s = this.sessions.get(accountId);
    this.sessions.delete(accountId);
    s?.api.listener.stop();
    // Đang chờ quét QR (vd vừa gỡ tài khoản) → huỷ luôn.
    this.qrAbort.get(accountId)?.();
    this.qrAbort.delete(accountId);
  }

  // ------------------------------------------------------------------ đăng nhập

  private async login(accountId: string, forceQr: boolean): Promise<void> {
    if (this.loggingIn.has(accountId)) return;
    this.loggingIn.add(accountId);
    try {
      const acc = await this.prisma.zaloAccount.findUnique({
        where: { id: accountId },
      });
      if (!acc || acc.deletedAt) return;
      this.drop(accountId);
      let api: API | null = null;
      let zalo: Zalo | null = null;
      if (!forceQr && acc.encryptedSession) {
        try {
          const cred = JSON.parse(
            decryptToken(acc.encryptedSession, this.secret()),
          ) as Credentials;
          zalo = new Zalo(ZALO_OPTIONS);
          api = await zalo.login(cred);
        } catch (e) {
          this.logger.warn(
            `Phiên cũ của ${acc.label} không dùng được: ${errText(e)}`,
          );
          await this.setAccount(accountId, {
            status: 'disconnected',
            lastError:
              'Phiên đăng nhập Zalo đã hết hạn — Admin/người phụ trách bấm "Quét QR" để đăng nhập lại',
          });
          return;
        }
      } else {
        ({ api, zalo } = await this.loginQr(accountId));
        if (!api || !zalo) return;
      }
      // Vừa quét QR xong → tự xin điện thoại đồng bộ tin cũ (giống Zalo Web).
      await this.attach(accountId, api, zalo, forceQr);
    } catch (e) {
      this.logger.error(`Đăng nhập ${accountId} lỗi: ${errText(e)}`);
      await this.setAccount(accountId, {
        status: 'error',
        lastError: errText(e).slice(0, 500),
        qrImage: null,
      }).catch(() => undefined);
    } finally {
      this.loggingIn.delete(accountId);
    }
  }

  private async loginQr(
    accountId: string,
  ): Promise<{ api: API | null; zalo: Zalo | null }> {
    const zalo = new Zalo(ZALO_OPTIONS);
    let cred: Credentials | null = null;
    let ended = false;
    const fail = async (lastError: string) => {
      ended = true;
      await this.setAccount(accountId, {
        status: 'error',
        lastError,
        qrImage: null,
      });
    };
    try {
      const api = await zalo.loginQR({}, async (event) => {
        switch (event.type) {
          case LoginQRCallbackEventType.QRCodeGenerated: {
            this.qrAbort.set(accountId, event.actions.abort);
            const img = event.data.image;
            await this.setAccount(accountId, {
              status: 'pending_qr',
              lastError: null,
              qrImage: img.startsWith('data:')
                ? img
                : `data:image/png;base64,${img}`,
              qrUpdatedAt: new Date(),
            });
            break;
          }
          case LoginQRCallbackEventType.QRCodeExpired:
            await fail('Mã QR đã hết hạn — bấm "Quét QR" để lấy mã mới');
            event.actions.abort();
            break;
          case LoginQRCallbackEventType.QRCodeScanned:
            await this.setAccount(accountId, {
              lastError: `Đã quét bởi ${event.data.display_name} — xác nhận đăng nhập trên điện thoại`,
            });
            break;
          case LoginQRCallbackEventType.QRCodeDeclined:
            await fail('Điện thoại đã từ chối đăng nhập');
            event.actions.abort();
            break;
          case LoginQRCallbackEventType.GotLoginInfo:
            this.qrAbort.delete(accountId);
            cred = {
              cookie: event.data.cookie,
              imei: event.data.imei,
              userAgent: event.data.userAgent,
            };
            break;
        }
      });
      if (!cred) throw new Error('Zalo không trả về thông tin phiên đăng nhập');
      await this.prisma.zaloAccount.update({
        where: { id: accountId },
        data: {
          encryptedSession: encryptToken(JSON.stringify(cred), this.secret()),
        },
      });
      return { api, zalo };
    } catch (e) {
      if (!ended) await fail(`Đăng nhập QR lỗi: ${errText(e)}`.slice(0, 500));
      return { api: null, zalo: null };
    }
  }

  /** Gắn phiên đã đăng nhập: kiểm trùng tài khoản Zalo, lưu hồ sơ, mở bộ nghe tin. */
  private async attach(
    accountId: string,
    api: API,
    zalo: Zalo,
    syncAfter = false,
  ): Promise<void> {
    const uid = api.getOwnId();
    const other = await this.prisma.zaloAccount.findFirst({
      where: { zaloUid: uid, id: { not: accountId }, deletedAt: null },
      select: { label: true },
    });
    if (other) {
      await this.setAccount(accountId, {
        status: 'error',
        encryptedSession: null,
        qrImage: null,
        lastError: `Tài khoản Zalo này đã được thêm ở mục "${other.label}"`,
      });
      return;
    }
    let name: string | null = null;
    let avatar: string | null = null;
    let phone: string | null = null;
    let friendCount: number | null = null;
    try {
      friendCount = (await api.getAllFriends()).length;
    } catch (e) {
      this.logger.warn(`Không đếm được bạn bè Zalo: ${errText(e)}`);
    }
    try {
      const info = await api.fetchAccountInfo();
      name = info.profile.displayName || info.profile.zaloName || null;
      avatar = info.profile.avatar || null;
      phone = normalizePhone(info.profile.phoneNumber);
    } catch (e) {
      this.logger.warn(`Không lấy được hồ sơ Zalo: ${errText(e)}`);
    }
    this.sessions.set(accountId, { api, zalo });
    const l = api.listener;
    l.on('connected', () => {
      void this.setAccount(accountId, {
        status: 'connected',
        lastError: null,
        connectedAt: new Date(),
      });
      // Lấy bù tin gần nhất (lúc tiến trình tắt/mất mạng).
      l.requestOldMessages(ThreadType.User);
    });
    l.on('message', (m) => void this.onMessage(accountId, m, false));
    l.on('old_messages', (list, type) => {
      if (type !== ThreadType.User) return;
      void (async () => {
        for (const m of list) await this.onMessage(accountId, m, true);
      })();
    });
    l.on(
      'seen_messages',
      (list) => void this.onStatus(accountId, list, 'seen'),
    );
    l.on(
      'delivered_messages',
      (list) => void this.onStatus(accountId, list, 'delivered'),
    );
    l.on('undo', (u) => void this.onUndo(accountId, u));
    l.on('error', (e) =>
      this.logger.warn(`Zalo ${accountId} lỗi: ${errText(e)}`),
    );
    l.on('closed', (code) => {
      if (this.sessions.get(accountId)?.api !== api) return; // đã thay phiên khác
      this.sessions.delete(accountId);
      const lastError =
        code === CloseReason.DuplicateConnection
          ? 'Zalo Web của tài khoản này vừa được mở ở nơi khác nên RMS bị ngắt — đóng Zalo Web kia rồi bấm "Kết nối lại"'
          : code === CloseReason.KickConnection
            ? 'Zalo đã đăng xuất phiên này — bấm "Quét QR" để đăng nhập lại'
            : 'Mất kết nối Zalo — bấm "Kết nối lại"';
      void this.setAccount(accountId, { status: 'disconnected', lastError });
    });
    await this.setAccount(accountId, {
      zaloUid: uid,
      zaloName: name,
      avatarUrl: avatar,
      zaloPhone: phone,
      friendCount,
      qrImage: null,
      lastError: null,
    });
    if (syncAfter) l.once('cipher_key', () => void this.syncOld(accountId));
    l.start({ retryOnClose: true });
  }

  // ------------------------------------------------------------------ đồng bộ tin cũ

  /** Tài khoản đang đồng bộ tin cũ — không chạy 2 lượt song song. */
  private readonly syncing = new Set<string>();

  /**
   * Xin điện thoại gửi tin 1-1 trong SYNC_DAYS ngày gần nhất (như "Đồng bộ tin nhắn" của Zalo Web):
   * điện thoại hiện hỏi, nhân viên bấm Đồng ý. Tiến độ ghi vào last_error để RMS hiện cho người xem.
   */
  private async syncOld(accountId: string): Promise<void> {
    const api = this.sessions.get(accountId)?.api;
    if (!api || this.syncing.has(accountId)) return;
    this.syncing.add(accountId);
    const note = (lastError: string) =>
      this.setAccount(accountId, { lastError: lastError.slice(0, 500) }).catch(
        () => undefined,
      );
    try {
      await note(
        'Đồng bộ tin nhắn cũ: mở Zalo trên điện thoại và bấm Đồng ý khi được hỏi…',
      );
      const from = new Date();
      from.setHours(0, 0, 0, 0);
      from.setDate(from.getDate() - SYNC_DAYS);
      const res = await api.syncMessages({
        from: from.getTime(),
        deviceName: 'Saram RMS',
        onProgress: (p) => {
          if (p.type === 'device_status') {
            if (p.status === SyncDeviceStatus.Confirmed)
              void note(
                'Đồng bộ tin nhắn cũ: điện thoại đã đồng ý, đang nhận tin…',
              );
          } else if (p.type === 'messages') {
            void note(
              `Đồng bộ tin nhắn cũ: đã nhận ${p.messages} tin (${p.conversations}/${p.totalConversations} hội thoại)…`,
            );
          }
        },
      });
      const ownId = api.getOwnId();
      let saved = 0;
      let convs = 0;
      for (const c of res.conversations) {
        if (c.type !== ThreadType.User || !c.threadId) continue; // chỉ chat 1-1
        let convId: string | null = null;
        for (const m of c.messages) {
          const id = await this.saveSynced(accountId, ownId, c.threadId, m);
          if (id) {
            saved++;
            convId = id;
          }
        }
        if (convId) {
          convs++;
          // Báo RMS một lần mỗi hội thoại (không bắn từng tin).
          await this.emit({ t: 'message', accountId, conversationId: convId });
        }
      }
      await note(
        `Đã đồng bộ ${saved} tin nhắn cũ (${convs} hội thoại, ${SYNC_DAYS} ngày gần nhất)`,
      );
    } catch (e) {
      this.logger.warn(`Đồng bộ tin cũ ${accountId} lỗi: ${errText(e)}`);
      await note(
        `Chưa đồng bộ được tin nhắn cũ (${errText(e)}) — mở Zalo trên điện thoại, có mạng rồi bấm "Đồng bộ tin nhắn cũ" lại`,
      );
    } finally {
      this.syncing.delete(accountId);
    }
  }

  /** Lưu một tin đồng bộ từ điện thoại; trả mã hội thoại nếu là tin mới. */
  private saveSynced(
    accountId: string,
    ownId: string,
    threadId: string,
    m: SyncedMessage,
  ): Promise<string | null> {
    // Không giải được người gửi → đoán theo trạng thái (tin mình gửi: Gửi lỗi / Đang gửi / Đã gửi).
    const out = m.uidFrom
      ? m.uidFrom === ownId
      : Number(m.status) >= 1 && Number(m.status) <= 3;
    return this.saveMessage(accountId, {
      threadId,
      out,
      name: null,
      zaloMsgId: m.msgId !== '0' ? m.msgId : `c${m.cliMsgId}`,
      mapped: mapSyncedMessage(m),
      sentAt: new Date(Number(m.ts) || Date.now()),
      backfill: true,
    });
  }

  // ------------------------------------------------------------------ nhận tin

  private async ensureContact(
    accountId: string,
    uid: string,
    fallbackName: string | null,
    phone: string | null = null,
  ) {
    const found = await this.prisma.zaloContact.findUnique({
      where: {
        zaloAccountId_zaloUid: { zaloAccountId: accountId, zaloUid: uid },
      },
      include: { conversation: true },
    });
    if (found?.conversation) return found.conversation;
    let displayName = fallbackName || 'Người dùng Zalo';
    let avatarUrl: string | null = null;
    let contactPhone = phone;
    const api = this.sessions.get(accountId)?.api;
    if (api && !found) {
      try {
        const res = await api.getUserInfo(uid);
        const p = Object.values(res.changed_profiles ?? {})[0];
        if (p) {
          displayName = p.displayName || p.zaloName || displayName;
          avatarUrl = p.avatar || null;
          contactPhone = contactPhone ?? normalizePhone(p.phoneNumber);
        }
      } catch (e) {
        this.logger.warn(
          `Không lấy được hồ sơ người chat ${uid}: ${errText(e)}`,
        );
      }
    }
    const contact =
      found ??
      (await this.prisma.zaloContact.upsert({
        where: {
          zaloAccountId_zaloUid: { zaloAccountId: accountId, zaloUid: uid },
        },
        create: {
          zaloAccountId: accountId,
          zaloUid: uid,
          displayName: displayName.slice(0, 255),
          avatarUrl,
          phone: contactPhone,
        },
        update: {},
      }));
    return this.prisma.zaloConversation.upsert({
      where: { contactId: contact.id },
      create: { zaloAccountId: accountId, contactId: contact.id },
      update: {},
    });
  }

  private async onMessage(
    accountId: string,
    msg: Message,
    backfill: boolean,
  ): Promise<void> {
    if (msg.type !== ThreadType.User) return; // giai đoạn 1: chỉ chat 1-1
    const d = msg.data;
    const convId = await this.saveMessage(accountId, {
      threadId: msg.threadId,
      out: msg.isSelf,
      name: msg.isSelf ? null : d.dName,
      zaloMsgId: String(d.msgId),
      mapped: mapZaloMessage(d),
      sentAt: new Date(Number(d.ts) || Date.now()),
      backfill,
    });
    if (convId)
      await this.emit({
        t: 'message',
        accountId,
        conversationId: convId,
      }).catch(() => undefined);
  }

  /** Lưu một tin (trùng mã tin thì bỏ qua). Trả mã hội thoại nếu có tin mới, null nếu không. */
  private async saveMessage(
    accountId: string,
    a: {
      threadId: string;
      out: boolean;
      name: string | null;
      zaloMsgId: string;
      mapped: MappedZaloMessage;
      sentAt: Date;
      backfill: boolean;
    },
  ): Promise<string | null> {
    const { out, zaloMsgId, mapped, sentAt, backfill } = a;
    try {
      const conv = await this.ensureContact(accountId, a.threadId, a.name);
      const exists = await this.prisma.zaloMessage.findUnique({
        where: {
          conversationId_zaloMsgId: { conversationId: conv.id, zaloMsgId },
        },
        select: { id: true },
      });
      if (exists) return null;
      if (out) {
        // Bản sao của tin vừa gửi từ RMS → chỉ ghi mã tin, không tạo tin thứ hai.
        const pending = await this.prisma.zaloMessage.findFirst({
          where: {
            conversationId: conv.id,
            zaloMsgId: null,
            sentById: { not: null },
            status: { in: ['queued', 'sent'] },
            kind: mapped.kind,
            ...(mapped.kind === 'text' ? { text: mapped.text } : {}),
            createdAt: { gte: new Date(Date.now() - ECHO_WINDOW_MS) },
          },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
        });
        if (pending) {
          await this.prisma.zaloMessage.update({
            where: { id: pending.id },
            data: { zaloMsgId, status: 'sent' },
          });
          return conv.id;
        }
      }
      await this.prisma.zaloMessage.create({
        data: {
          conversationId: conv.id,
          zaloMsgId,
          direction: out ? 'out' : 'in',
          kind: mapped.kind,
          text: mapped.text,
          attachment: mapped.attachment ?? undefined,
          status: 'sent',
          sentAt,
        },
      });
      const newer = !conv.lastMessageAt || sentAt >= conv.lastMessageAt;
      await this.prisma.zaloConversation.update({
        where: { id: conv.id },
        data: {
          ...(newer
            ? { lastMessageAt: sentAt, lastMessageText: mapped.preview }
            : {}),
          ...(out
            ? !conv.lastOutboundAt || sentAt > conv.lastOutboundAt
              ? { lastOutboundAt: sentAt, unreadCount: 0 }
              : {}
            : !conv.lastInboundAt || sentAt > conv.lastInboundAt
              ? {
                  lastInboundAt: sentAt,
                  ...(backfill ? {} : { unreadCount: { increment: 1 } }),
                }
              : {}),
        },
      });
      return conv.id;
    } catch (e) {
      this.logger.warn(`Lưu tin Zalo lỗi: ${errText(e)}`);
      return null;
    }
  }

  private async onStatus(
    accountId: string,
    list: (SeenMessage | DeliveredMessage)[],
    status: 'seen' | 'delivered',
  ): Promise<void> {
    try {
      for (const item of list) {
        if (item.type !== ThreadType.User) continue;
        const contact = await this.prisma.zaloContact.findUnique({
          where: {
            zaloAccountId_zaloUid: {
              zaloAccountId: accountId,
              zaloUid: item.threadId,
            },
          },
          select: { conversation: { select: { id: true } } },
        });
        const convId = contact?.conversation?.id;
        if (!convId) continue;
        const n = await this.prisma.zaloMessage.updateMany({
          where: {
            conversationId: convId,
            direction: 'out',
            status: {
              in: status === 'seen' ? ['sent', 'delivered'] : ['sent'],
            },
          },
          data: { status },
        });
        if (n.count)
          await this.emit({ t: 'message', accountId, conversationId: convId });
      }
    } catch (e) {
      this.logger.warn(`Cập nhật trạng thái tin lỗi: ${errText(e)}`);
    }
  }

  private async onUndo(accountId: string, u: Undo): Promise<void> {
    try {
      const id = String(u.data.content.globalMsgId);
      const m = await this.prisma.zaloMessage.findFirst({
        where: { zaloMsgId: id, conversation: { zaloAccountId: accountId } },
        select: { id: true, conversationId: true },
      });
      if (!m) return;
      await this.prisma.zaloMessage.update({
        where: { id: m.id },
        data: { status: 'recalled' },
      });
      await this.emit({
        t: 'message',
        accountId,
        conversationId: m.conversationId,
      });
    } catch (e) {
      this.logger.warn(`Thu hồi tin lỗi: ${errText(e)}`);
    }
  }

  // ------------------------------------------------------------------ gửi tin

  private async send(messageId: string): Promise<void> {
    const m = await this.prisma.zaloMessage.findUnique({
      where: { id: messageId },
      include: { conversation: { include: { contact: true } } },
    });
    if (!m || m.status !== 'queued') return;
    const accountId = m.conversation.zaloAccountId;
    const fail = async (error: string) => {
      await this.prisma.zaloMessage.update({
        where: { id: m.id },
        data: { status: 'failed', error: error.slice(0, 500) },
      });
      await this.emit({
        t: 'message',
        accountId,
        conversationId: m.conversationId,
      });
    };
    const api = this.sessions.get(accountId)?.api;
    if (!api) return fail('Tài khoản Zalo chưa kết nối — tin chưa được gửi');
    try {
      const uid = m.conversation.contact.zaloUid;
      let zaloId: number | undefined;
      if (m.kind === 'image') {
        const a = (m.attachment ?? {}) as Record<string, unknown>;
        const data = await readFile(
          join(process.cwd(), ...ZALO_UPLOAD_SUBDIR, String(a.path)),
        );
        const res = await api.sendMessage(
          {
            msg: m.text ?? '',
            attachments: [
              {
                data,
                filename: (typeof a.name === 'string' && a.name
                  ? a.name
                  : 'anh.jpg') as `${string}.${string}`,
                metadata: {
                  totalSize: data.length,
                  width: Number(a.width) || undefined,
                  height: Number(a.height) || undefined,
                },
              },
            ],
          },
          uid,
          ThreadType.User,
        );
        zaloId = res.attachment[0]?.msgId ?? res.message?.msgId;
      } else {
        const res = await api.sendMessage(
          { msg: m.text ?? '' },
          uid,
          ThreadType.User,
        );
        zaloId = res.message?.msgId;
      }
      const now = new Date();
      await this.prisma.zaloMessage.update({
        where: { id: m.id },
        data: {
          status: 'sent',
          error: null,
          ...(zaloId !== undefined ? { zaloMsgId: String(zaloId) } : {}),
        },
      });
      await this.prisma.zaloConversation.update({
        where: { id: m.conversationId },
        data: { lastOutboundAt: now, unreadCount: 0 },
      });
      await this.emit({
        t: 'message',
        accountId,
        conversationId: m.conversationId,
      });
    } catch (e) {
      await fail(`Zalo từ chối gửi: ${errText(e)}`);
    }
  }

  // ------------------------------------------------------------------ tìm theo SĐT

  private async find(cmd: Extract<ZaloCommand, { t: 'find' }>): Promise<void> {
    const api = this.sessions.get(cmd.accountId)?.api;
    if (!api) {
      await this.emit({
        t: 'found',
        reqId: cmd.reqId,
        error: 'Tài khoản Zalo chưa kết nối',
      });
      return;
    }
    try {
      const u = await api.findUser(cmd.phone);
      if (!u?.uid) throw new Error('not found');
      const conv = await this.ensureContact(
        cmd.accountId,
        u.uid,
        u.display_name || u.zalo_name,
        cmd.phone,
      );
      await this.emit({
        t: 'found',
        reqId: cmd.reqId,
        conversationId: conv.id,
      });
    } catch {
      await this.emit({
        t: 'found',
        reqId: cmd.reqId,
        error: 'Số này chưa có Zalo hoặc đã chặn tìm kiếm qua số điện thoại',
      });
    }
  }
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
