import { can } from '../common/permissions/capability-catalog';
import { NO_MATCH_UUID } from '../common/utils/no-match-uuid';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { UpdateWorkTimeDto } from './dto/update-work-time.dto';
import {
  AccountRole,
  CheckinStatus as CheckinStatusValue,
  Prisma,
} from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { AuthenticatedUser } from '../common/interfaces/jwt-payload.interface';
import { CreateCheckinDto } from './dto/create-checkin.dto';
import { UpdateCompanyLocationDto } from './dto/update-company-location.dto';
import { DEFAULT_OFFICE, type Office } from '../common/constants/office';
import { ListCheckinQueryDto } from './dto/list-checkin-query.dto';
import {
  AccountDeviceListItemDto,
  CheckinListResponseDto,
  CheckinRecordResponseDto,
  CheckinStatusResponseDto,
  CompanyLocationResponseDto,
  WorkTimeResponseDto,
} from './dto/checkin-response.dto';
import { parseUserAgent, resolveMobileDevice } from './user-agent.util';
import { ReportDeviceDto } from './dto/report-device.dto';

const TIMEZONE = 'Asia/Ho_Chi_Minh';

/**
 * Ai phải Check in (yêu cầu người dùng 2026-11-12): "Hễ không phải là admin
 * hoặc manager thì đều phải check in" — MỌI vị trí khác (Leader, Sale, MKT, NV
 * Media, NV Tuyển dụng, NV Đưa đón, Kế toán...). Trước đây chỉ Leader/MKT/Sale/
 * Sub Leader.
 */
const NO_CHECKIN_ROLES: AccountRole[] = ['admin', 'manager'];

/**
 * Yêu cầu trực tiếp người dùng (2026-07-24): "Trang chấm công GPS chỉ có
 * quản lý và admin xem được, còn lại không ai có quyền" — SIẾT LẠI so với
 * Mục 10 gốc (từng cho cả Leader/Nhân viên xem, chỉ khác phạm vi chi
 * tiết). Chỉ ảnh hưởng "trang quản lý Check in" (GET /checkin/records) —
 * KHÔNG đụng tới việc Leader/Nhân viên/Sale/MKT tự Check in cho chính
 * mình (mọi vị trí trừ NO_CHECKIN_ROLES, GET /checkin/status, GET /checkin/preview,
 * POST /checkin — vẫn giữ nguyên, đó là hành động tự phục vụ khác hẳn
 * "xem trang quản lý").
 */
// Xem trang quản lý, xem chi tiết GPS/IP/thiết bị của người khác, reset/duyệt
// hợp lệ/ghi chú Check in, cấu hình vị trí công ty: quyền checkin.manage
// (mặc định Admin/Quản lý — phân quyền chi tiết 2026-11-07).

/** Mục 3, yêu cầu người dùng: "Accuracy lớn hơn 100m -> Cần xác minh". */
const ACCURACY_NEEDS_VERIFICATION_METERS = 100;

/** Bán kính Trái Đất (mét) — dùng cho công thức Haversine. */
const EARTH_RADIUS_METERS = 6371000;

const ACCOUNT_SELECT = {
  id: true,
  fullName: true,
  avatarUrl: true,
  role: true,
  position: true,
  teamId: true,
  status: true,
  team: { select: { id: true, name: true } },
} satisfies Prisma.AccountSelect;

/** "YYYY-MM-DD" theo timezone hệ thống — dùng chung cách tính này trong toàn bộ module Chấm công (attendance.service.ts, leave-accrual.service.ts). */
function dateOnlyInTimezone(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function dateOnlyToUtcMidnight(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

/**
 * Công thức Haversine — khoảng cách đường chim bay giữa 2 tọa độ GPS, đơn
 * vị mét (Mục 3, yêu cầu người dùng: "công thức phù hợp như Haversine").
 */
function haversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

/**
 * Mục 3/4/9, yêu cầu người dùng: CẦN_XÁC_MINH được ưu tiên hơn (ghi đè) khi
 * accuracy > 100m HOẶC thiếu thông tin thiết bị cần thiết (Mục 9: "Thiếu
 * thông tin thiết bị cần thiết" là 1 căn cứ gắn cờ) — GPS không đủ tin cậy
 * thì không thể khẳng định "trong/ngoài bán kính", xếp riêng bất kể khoảng
 * cách.
 */
function classifyStatus(
  distanceMeters: number,
  radiusMeters: number,
  accuracyMeters: number,
  hasDeviceInfo: boolean,
): CheckinStatusValue {
  if (accuracyMeters > ACCURACY_NEEDS_VERIFICATION_METERS || !hasDeviceInfo) {
    return 'needs_verification';
  }
  return distanceMeters <= radiusMeters ? 'valid' : 'outside_company';
}

/**
 * Số phút muộn so với giờ đi làm cố định (2026-11-30, không còn "cho phép
 * muộn"): check in trong phút giờ đi làm trở về trước → 0. Chưa đặt giờ → null.
 */
function computeLateMinutes(
  checkedInAt: Date,
  workStartTime: string | null,
): number | null {
  if (!workStartTime) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(checkedInAt);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  const [startH, startM] = workStartTime.split(':').map(Number);
  const late = hour * 60 + minute - (startH * 60 + startM);
  return late > 0 ? late : 0;
}

/** Ghi chú ô chấm công thủ công được tick tự động từ Check in. */
const AUTO_ATTENDANCE_NOTE = 'Tự chấm theo Check in GPS';
/** Ghi chú ô ½ công tự chấm khi đi muộn từ 1 tiếng (2026-11-30). */
export const AUTO_HALF_DAY_NOTE = 'Đi muộn từ 1 tiếng — nghỉ nửa buổi';
/** Đi muộn từ số phút này trở lên → chấm nghỉ nửa buổi thay vì phạt tiền. */
export const HALF_DAY_LATE_MINUTES = 60;

function toRecordResponse(record: {
  id: string;
  accountId: string;
  attendanceDate: Date;
  checkedInAt: Date;
  latitude: number;
  longitude: number;
  accuracy: number;
  resolvedAddress: string | null;
  companyLatitude: number;
  companyLongitude: number;
  allowedRadius: number;
  distanceFromCompany: number;
  status: CheckinStatusValue;
  lateMinutes: number | null;
  ipAddress: string | null;
  deviceId: string | null;
  userAgent: string | null;
  device: string | null;
  operatingSystem: string | null;
  browser: string | null;
  note: string | null;
  createdAt: Date;
}): CheckinRecordResponseDto {
  return {
    id: record.id,
    account_id: record.accountId,
    attendance_date: record.attendanceDate.toISOString().slice(0, 10),
    checked_in_at: record.checkedInAt.toISOString(),
    latitude: record.latitude,
    longitude: record.longitude,
    accuracy: record.accuracy,
    resolved_address: record.resolvedAddress,
    company_latitude: record.companyLatitude,
    company_longitude: record.companyLongitude,
    allowed_radius_meters: record.allowedRadius,
    distance_from_company_meters: record.distanceFromCompany,
    status: record.status,
    late_minutes: record.lateMinutes,
    ip_address: record.ipAddress,
    device_id: record.deviceId,
    user_agent: record.userAgent,
    device: record.device,
    operating_system: record.operatingSystem,
    browser: record.browser,
    note: record.note,
    created_at: record.createdAt.toISOString(),
  };
}

/**
 * Mục 10: Leader/Nhân viên xem bản ghi Check in của NGƯỜI KHÁC (đồng đội
 * trong nhóm) thì KHÔNG được thấy GPS/IP/thiết bị chi tiết — chỉ Admin/
 * Quản lý (hoặc chính chủ bản ghi) mới thấy đầy đủ. Giữ lại trạng thái/địa
 * chỉ/khoảng cách/giờ vì cần thiết để quản lý theo dõi ai đã Check in.
 */
function redactRecordResponse(
  record: CheckinRecordResponseDto,
): CheckinRecordResponseDto {
  return {
    ...record,
    latitude: null,
    longitude: null,
    accuracy: null,
    company_latitude: null,
    company_longitude: null,
    ip_address: null,
    device_id: null,
    user_agent: null,
    device: null,
    operating_system: null,
    browser: null,
  };
}

/**
 * Dự án phụ — nâng cấp toàn diện (2026-07-15, ngoài phạm vi Design Freeze
 * docs/09-13, yêu cầu trực tiếp người dùng): "Check in GPS" trong module
 * Chấm công — triển khai theo 4 Phase (yêu cầu trực tiếp người dùng). PHASE
 * 4 (cuối cùng, bổ sung vào ĐÚNG service Phase 1+2+3, không tách riêng):
 * Admin Reset + audit log đầy đủ (Mục 8/9).
 */
@Injectable()
export class CheckinService {
  private readonly logger = new Logger(CheckinService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async getStatus(
    currentUser: AuthenticatedUser,
    requestIp: string | undefined,
    userAgent: string | undefined,
  ): Promise<CheckinStatusResponseDto> {
    const now = new Date();
    const attendanceDate = dateOnlyToUtcMidnight(
      dateOnlyInTimezone(now, TIMEZONE),
    );

    const existing = await this.prisma.checkinRecord.findFirst({
      where: { accountId: currentUser.id, attendanceDate, isVoided: false },
    });
    const companyLocation = await this.findOwnOfficeLocation(currentUser.id);

    const parsedUa = parseUserAgent(userAgent);

    return {
      checked_in_today: Boolean(existing),
      today_record: existing ? toRecordResponse(existing) : null,
      server_time: now.toISOString(),
      company_location_configured: Boolean(companyLocation),
      ip_address: requestIp ?? null,
      device: parsedUa.device,
      operating_system: parsedUa.operatingSystem,
      browser: parsedUa.browser,
    };
  }

  /**
   * Mục 6, yêu cầu người dùng: chặn trùng ở BACKEND/DATABASE, không chỉ
   * disable nút ở frontend — kiểm tra trước (thân thiện) rồi vẫn bắt lỗi
   * unique constraint (P2002) làm lớp chặn cuối cùng chống race condition.
   * Mục 5: IP lấy từ REQUEST phía server (KHÔNG tin body/header client tự
   * khai) — controller truyền `requestIp` từ `req.ip` (đã cấu hình `trust
   * proxy` ở main.ts), KHÔNG có field ip trong CreateCheckinDto.
   */
  async checkin(
    dto: CreateCheckinDto,
    currentUser: AuthenticatedUser,
    requestIp: string | undefined,
    userAgent: string | undefined,
  ): Promise<CheckinRecordResponseDto> {
    if (NO_CHECKIN_ROLES.includes(currentUser.role)) {
      throw new ForbiddenException(
        'Vai trò của bạn không sử dụng tính năng Check in',
      );
    }

    // Chỉ chấm công bằng điện thoại/máy tính bảng (2026-12-04) — chặn kiểu
    // điện thoại chấm cho mình, máy tính ở văn phòng chấm hộ người khác.
    const mobileDevice = resolveMobileDevice(
      parseUserAgent(userAgent),
      dto.is_touch,
    );
    if (!mobileDevice) {
      await this.auditLog.log({
        accountId: currentUser.id,
        actionType: 'reject',
        entityType: 'checkin_record',
        newValue: 'Từ chối: Check in bằng máy tính',
      });
      throw new ForbiddenException(
        'Chỉ chấm công được bằng điện thoại hoặc máy tính bảng',
      );
    }

    // Mỗi văn phòng một vị trí (2026-11-12): so với vị trí văn phòng của chính người check in.
    const companyLocation = await this.findOwnOfficeLocation(currentUser.id);
    if (!companyLocation) {
      throw new ForbiddenException(
        'Quản trị viên chưa thiết lập vị trí văn phòng của bạn',
      );
    }

    const now = new Date();
    const attendanceDate = dateOnlyToUtcMidnight(
      dateOnlyInTimezone(now, TIMEZONE),
    );

    const existing = await this.prisma.checkinRecord.findFirst({
      where: { accountId: currentUser.id, attendanceDate, isVoided: false },
    });
    if (existing) {
      // Mục 9, yêu cầu người dùng: ghi log riêng "Check in bị từ chối do đã
      // có bản ghi" (KHÁC action 'create' của lượt Check in thành công).
      await this.auditLog.log({
        accountId: currentUser.id,
        actionType: 'reject',
        entityType: 'checkin_record',
        entityId: existing.id,
        newValue: 'Từ chối: đã Check in hôm nay rồi',
      });
      throw new ForbiddenException('Bạn đã Check in hôm nay rồi');
    }

    const { distance, status } = this.computeDistanceAndStatus(
      dto.latitude,
      dto.longitude,
      dto.accuracy,
      Boolean(userAgent),
      companyLocation,
    );
    const parsedUa = parseUserAgent(userAgent);
    // Người trực ca Sáng hôm nay (theo Lịch trực, T2–T7) dùng giờ đi làm riêng.
    const onMorningDuty =
      !!companyLocation.dutyStartTime &&
      (await this.isOnMorningDuty(currentUser.id, attendanceDate));
    const lateMinutes = computeLateMinutes(
      now,
      onMorningDuty
        ? companyLocation.dutyStartTime
        : companyLocation.workStartTime,
    );

    try {
      const created = await this.prisma.checkinRecord.create({
        data: {
          accountId: currentUser.id,
          attendanceDate,
          checkedInAt: now,
          latitude: dto.latitude,
          longitude: dto.longitude,
          accuracy: dto.accuracy,
          resolvedAddress: dto.resolved_address ?? null,
          // Snapshot cấu hình công ty (Mục 6) — Admin đổi cấu hình sau
          // KHÔNG được làm thay đổi kết quả bản ghi cũ này.
          companyLatitude: companyLocation.latitude,
          companyLongitude: companyLocation.longitude,
          allowedRadius: companyLocation.allowedRadius,
          distanceFromCompany: distance,
          status,
          lateMinutes,
          ipAddress: requestIp ?? null,
          deviceId: dto.device_id ?? null,
          userAgent: userAgent ?? null,
          device: parsedUa.device,
          operatingSystem: parsedUa.operatingSystem,
          browser: parsedUa.browser,
        },
      });

      if (dto.device_id) {
        await this.recordDevice(currentUser.id, dto.device_id, mobileDevice, {
          userAgent,
          requestIp,
        });
      }

      // Mục 9: ghi log "Check in thành công".
      await this.auditLog.log({
        accountId: currentUser.id,
        actionType: 'create',
        entityType: 'checkin_record',
        entityId: created.id,
        newValue: `Trạng thái=${status}, khoảng cách=${Math.round(distance)}m${lateMinutes ? `, muộn ${lateMinutes} phút` : ''}`,
      });

      // Chấm công phần mềm (2026-11-30): trong bán kính + đúng giờ → tự tick
      // 1 công; trong bán kính + muộn từ 1 tiếng → tự chấm ½ công (nghỉ nửa
      // buổi). Muộn dưới 1 tiếng (phạt tiền) / ngoài vị trí / cần xác minh →
      // để trống, người chấm công xem xét.
      if (status === 'valid' && !lateMinutes) {
        await this.autoMark(
          currentUser.id,
          attendanceDate,
          currentUser.id,
          'present',
        );
      } else if (
        status === 'valid' &&
        lateMinutes !== null &&
        lateMinutes >= HALF_DAY_LATE_MINUTES
      ) {
        await this.autoMark(
          currentUser.id,
          attendanceDate,
          currentUser.id,
          'half',
        );
      }

      return toRecordResponse(created);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        await this.auditLog.log({
          accountId: currentUser.id,
          actionType: 'reject',
          entityType: 'checkin_record',
          newValue: 'Từ chối: đã Check in hôm nay rồi (race condition)',
        });
        throw new ForbiddenException('Bạn đã Check in hôm nay rồi');
      }
      throw error;
    }
  }

  private computeDistanceAndStatus(
    latitude: number,
    longitude: number,
    accuracy: number,
    hasDeviceInfo: boolean,
    companyLocation: {
      latitude: number;
      longitude: number;
      allowedRadius: number;
    },
  ): { distance: number; status: CheckinStatusValue } {
    const distance = haversineDistanceMeters(
      latitude,
      longitude,
      companyLocation.latitude,
      companyLocation.longitude,
    );
    const status = classifyStatus(
      distance,
      companyLocation.allowedRadius,
      accuracy,
      hasDeviceInfo,
    );
    return { distance, status };
  }

  /**
   * Tick 1 công (✓) vào bảng chấm công thủ công cho ngày check in — CHỈ khi ô
   * đó còn trống (không ghi đè công người chấm đã tick tay / NP / đơn nghỉ),
   * và người đó đang được tick "Chấm công". Lỗi ở đây không làm hỏng lượt
   * check in (chỉ ghi log).
   */
  private async autoMark(
    accountId: string,
    date: Date,
    actorId: string,
    status: 'present' | 'half',
  ): Promise<void> {
    const note =
      status === 'present' ? AUTO_ATTENDANCE_NOTE : AUTO_HALF_DAY_NOTE;
    try {
      const account = await this.prisma.account.findUnique({
        where: { id: accountId },
        select: { attendanceTracked: true },
      });
      if (!account?.attendanceTracked) return;
      const result = await this.prisma.attendanceRecord.createMany({
        data: [
          {
            accountId,
            date,
            status,
            note,
            createdById: actorId,
            updatedById: actorId,
          },
        ],
        skipDuplicates: true,
      });
      // Duyệt hợp lệ lượt đã bị tự chấm ½ → nâng lên 1 công (chỉ ô ½ tự động).
      const upgraded =
        status === 'present' && result.count === 0
          ? await this.prisma.attendanceRecord.updateMany({
              where: {
                accountId,
                date,
                status: 'half',
                note: AUTO_HALF_DAY_NOTE,
              },
              data: { status: 'present', note, updatedById: actorId },
            })
          : { count: 0 };
      if (result.count > 0 || upgraded.count > 0) {
        await this.auditLog.log({
          accountId: actorId,
          actionType: 'create',
          entityType: 'attendance_record',
          entityId: accountId,
          fieldChanged: 'checkin_auto',
          newValue: `${date.toISOString().slice(0, 10)}: ${status} (${note})`,
        });
      }
    } catch (error) {
      this.logger.error(
        `Tự chấm công theo Check in thất bại (account=${accountId})`,
        error as Error,
      );
    }
  }

  /**
   * Người này có trực ca Sáng ngày `date` không — đọc Lịch trực (trang Báo cáo).
   * Chỉ T2–T7 (Chủ nhật không áp dụng). Ô chọn cả nhóm → mọi thành viên nhóm đó.
   */
  private async isOnMorningDuty(
    accountId: string,
    date: Date,
  ): Promise<boolean> {
    const weekday = date.getUTCDay(); // 0 = Chủ nhật
    if (weekday === 0) return false;
    const monday = new Date(date.getTime() - (weekday - 1) * 86400000);
    const roster = await this.prisma.dutyRoster.findUnique({
      where: { weekStart: monday },
      select: { cells: true },
    });
    const cell = (roster?.cells as Record<string, unknown> | undefined)?.[
      `${weekday}_morning`
    ];
    if (!Array.isArray(cell)) return false;
    if (cell.includes(`a:${accountId}`)) return true;
    const teamIds = cell
      .filter((v): v is string => typeof v === 'string' && v.startsWith('t:'))
      .map((v) => v.slice(2));
    if (teamIds.length === 0) return false;
    const account = await this.prisma.account.findUnique({
      where: { id: accountId },
      select: { teamId: true },
    });
    return !!account?.teamId && teamIds.includes(account.teamId);
  }

  /**
   * Máy đang mở app (2026-12-04): điện thoại/máy tính bảng → ghi vào danh sách
   * thiết bị của người này (lần đầu thì thêm mới, các lần sau chỉ cập nhật
   * lần cuối). Máy tính bỏ qua.
   */
  async reportDevice(
    dto: ReportDeviceDto,
    currentUser: AuthenticatedUser,
    requestIp: string | undefined,
    userAgent: string | undefined,
  ): Promise<{ recorded: boolean }> {
    const mobileDevice = resolveMobileDevice(
      parseUserAgent(userAgent),
      dto.is_touch,
    );
    if (!mobileDevice) return { recorded: false };
    await this.recordDevice(currentUser.id, dto.device_id, mobileDevice, {
      userAgent,
      requestIp,
    });
    return { recorded: true };
  }

  private async recordDevice(
    accountId: string,
    deviceId: string,
    device: string,
    info: {
      userAgent: string | undefined;
      requestIp: string | undefined;
    },
  ): Promise<void> {
    const parsed = parseUserAgent(info.userAgent);
    const data = {
      device,
      operatingSystem: device === 'iPad' ? 'iPadOS' : parsed.operatingSystem,
      browser: parsed.browser,
      userAgent: info.userAgent?.slice(0, 500) ?? null,
      lastIp: info.requestIp ?? null,
      lastSeenAt: new Date(),
    };
    try {
      await this.prisma.accountDevice.upsert({
        where: { accountId_deviceId: { accountId, deviceId } },
        create: { accountId, deviceId, ...data },
        update: data,
      });
    } catch (error) {
      // Ghi danh sách máy hỏng không được chặn việc chấm công.
      this.logger.warn(`Không ghi được thiết bị: ${String(error)}`);
    }
  }

  /** Danh sách điện thoại/máy tính bảng theo nhân viên (2026-12-04) — quyền checkin.manage. */
  async listDevices(
    currentUser: AuthenticatedUser,
    office?: Office,
  ): Promise<AccountDeviceListItemDto[]> {
    if (!can(currentUser, 'checkin.manage')) {
      throw new ForbiddenException('Bạn không có quyền xem thiết bị');
    }
    const devices = await this.prisma.accountDevice.findMany({
      where: office ? { account: { office } } : {},
      include: { account: { select: { fullName: true } } },
      orderBy: [{ account: { fullName: 'asc' } }, { firstSeenAt: 'asc' }],
    });
    // Một máy dùng cho nhiều tài khoản = nghi chấm hộ.
    const accountsByDevice = new Map<string, string[]>();
    for (const d of devices) {
      accountsByDevice.set(d.deviceId, [
        ...(accountsByDevice.get(d.deviceId) ?? []),
        d.account.fullName,
      ]);
    }
    return devices.map((d) => ({
      id: d.id,
      account_id: d.accountId,
      full_name: d.account.fullName,
      device_id: d.deviceId,
      device: d.device,
      operating_system: d.operatingSystem,
      browser: d.browser,
      first_seen_at: d.firstSeenAt.toISOString(),
      last_seen_at: d.lastSeenAt.toISOString(),
      shared_with: (accountsByDevice.get(d.deviceId) ?? []).filter(
        (name) => name !== d.account.fullName,
      ),
    }));
  }

  /** Giờ đi làm của 1 văn phòng (2026-11-30) — quyền checkin.manage. */
  async getWorkTime(
    currentUser: AuthenticatedUser,
    office: Office = DEFAULT_OFFICE,
  ): Promise<WorkTimeResponseDto> {
    if (!can(currentUser, 'checkin.manage')) {
      throw new ForbiddenException('Bạn không có quyền xem giờ đi làm');
    }
    const config = await this.prisma.companyLocationConfig.findFirst({
      where: { office },
      select: { workStartTime: true, dutyStartTime: true },
    });
    return {
      office,
      location_configured: Boolean(config),
      work_start_time: config?.workStartTime ?? null,
      duty_start_time: config?.dutyStartTime ?? null,
    };
  }

  /**
   * Đặt giờ đi làm (2026-11-30). Lưu cùng bản ghi vị trí văn phòng nên văn
   * phòng phải cài vị trí trước. Chỉ áp cho lượt check in SAU khi lưu — lượt
   * cũ giữ số phút muộn đã tính (giống snapshot vị trí).
   */
  async updateWorkTime(
    dto: UpdateWorkTimeDto,
    currentUser: AuthenticatedUser,
    office: Office = DEFAULT_OFFICE,
  ): Promise<WorkTimeResponseDto> {
    if (!can(currentUser, 'checkin.manage')) {
      throw new ForbiddenException('Bạn không có quyền đặt giờ đi làm');
    }
    const existing = await this.prisma.companyLocationConfig.findFirst({
      where: { office },
    });
    if (!existing) {
      throw new BadRequestException(
        'Văn phòng này chưa cài vị trí Check in — cài vị trí trước rồi mới đặt giờ đi làm',
      );
    }
    const workStartTime = dto.work_start_time || null;
    const dutyStartTime = dto.duty_start_time || null;
    await this.prisma.companyLocationConfig.update({
      where: { id: existing.id },
      data: {
        workStartTime,
        dutyStartTime,
        updatedById: currentUser.id,
      },
    });
    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: 'update',
      entityType: 'company_location_config',
      entityId: existing.id,
      fieldChanged: `work_time_${office}`,
      oldValue: `chung ${existing.workStartTime ?? 'chưa đặt'}, trực sáng ${existing.dutyStartTime ?? 'như giờ chung'}`,
      newValue: `chung ${workStartTime ?? 'chưa đặt'}, trực sáng ${dutyStartTime ?? 'như giờ chung'}`,
    });
    return {
      office,
      location_configured: true,
      work_start_time: workStartTime,
      duty_start_time: dutyStartTime,
    };
  }

  /** Vị trí văn phòng mà tài khoản này thuộc về (tài khoản cũ = VP Hà Nội). */
  private async findOwnOfficeLocation(accountId: string) {
    const account = await this.prisma.account.findUnique({
      where: { id: accountId },
      select: { office: true },
    });
    return this.prisma.companyLocationConfig.findFirst({
      where: { office: account?.office ?? DEFAULT_OFFICE },
    });
  }

  /** Mục 7: "Chỉ Admin được xem và thay đổi cấu hình này." */
  async getCompanyLocation(
    currentUser: AuthenticatedUser,
    office: Office = DEFAULT_OFFICE,
  ): Promise<CompanyLocationResponseDto | null> {
    if (!can(currentUser, 'checkin.manage')) {
      throw new ForbiddenException(
        'Chỉ Admin/Quản lý được xem cấu hình vị trí công ty',
      );
    }
    const config = await this.prisma.companyLocationConfig.findFirst({
      where: { office },
      include: { updatedBy: { select: { fullName: true } } },
    });
    if (!config) return null;
    return {
      office: config.office,
      address: config.address,
      latitude: config.latitude,
      longitude: config.longitude,
      allowed_radius_meters: config.allowedRadius,
      updated_at: config.updatedAt.toISOString(),
      updated_by_name: config.updatedBy.fullName,
    };
  }

  /**
   * Singleton (Mục 7) — luôn chỉ 1 bản ghi: update bản ghi hiện có nếu đã
   * tồn tại, tạo mới nếu đây là lần đầu Admin cấu hình.
   */
  async updateCompanyLocation(
    dto: UpdateCompanyLocationDto,
    currentUser: AuthenticatedUser,
    office: Office = DEFAULT_OFFICE,
  ): Promise<CompanyLocationResponseDto> {
    if (!can(currentUser, 'checkin.manage')) {
      throw new ForbiddenException(
        'Chỉ Admin/Quản lý được thay đổi cấu hình vị trí công ty',
      );
    }

    // Mỗi văn phòng đúng 1 bản ghi: sửa bản ghi của văn phòng đó nếu đã có, chưa có thì tạo.
    const existing = await this.prisma.companyLocationConfig.findFirst({
      where: { office },
    });
    const data = {
      office,
      address: dto.address.trim(),
      latitude: dto.latitude,
      longitude: dto.longitude,
      allowedRadius: dto.allowed_radius_meters,
      updatedById: currentUser.id,
    };

    const saved = existing
      ? await this.prisma.companyLocationConfig.update({
          where: { id: existing.id },
          data,
          include: { updatedBy: { select: { fullName: true } } },
        })
      : await this.prisma.companyLocationConfig.create({
          data,
          include: { updatedBy: { select: { fullName: true } } },
        });

    // Mục 9, yêu cầu người dùng: "Lưu audit log cho: ... Thay đổi cấu hình vị trí công ty".
    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: 'update',
      entityType: 'company_location_config',
      entityId: saved.id,
      fieldChanged: office,
      oldValue: existing
        ? `${existing.address} (${existing.latitude}, ${existing.longitude}, bán kính ${existing.allowedRadius}m)`
        : undefined,
      newValue: `${saved.address} (${saved.latitude}, ${saved.longitude}, bán kính ${saved.allowedRadius}m)`,
    });

    return {
      office: saved.office,
      address: saved.address,
      latitude: saved.latitude,
      longitude: saved.longitude,
      allowed_radius_meters: saved.allowedRadius,
      updated_at: saved.updatedAt.toISOString(),
      updated_by_name: saved.updatedBy.fullName,
    };
  }

  /**
   * Mục 11, yêu cầu người dùng: "trang quản lý Check in" — danh sách nhân
   * viên trong phạm vi + bản ghi Check in của họ TRONG 1 NGÀY, lọc theo
   * nhóm/nhân viên/trạng thái. Phạm vi RBAC giống hệt attendance.service.ts
   * (resolveEmployeeWhere) — Admin/Quản lý toàn bộ, Leader nhóm mình, Nhân
   * viên chỉ chính mình (Mục 10).
   */
  async listRecords(
    query: ListCheckinQueryDto,
    currentUser: AuthenticatedUser,
  ): Promise<CheckinListResponseDto> {
    if (!can(currentUser, 'checkin.manage')) {
      throw new ForbiddenException('Bạn không có quyền xem Check in');
    }

    const employeeWhere = await this.resolveEmployeeWhere(query, currentUser);
    const employees = await this.prisma.account.findMany({
      where: {
        ...employeeWhere,
        // Tab văn phòng đang xem (2026-11-12).
        ...(query.office ? { office: query.office } : {}),
      },
      select: ACCOUNT_SELECT,
      orderBy: [{ role: 'asc' }, { fullName: 'asc' }],
    });

    const attendanceDate = dateOnlyToUtcMidnight(query.date);
    const employeeIds = employees.map((e) => e.id);
    const records =
      employeeIds.length === 0
        ? []
        : await this.prisma.checkinRecord.findMany({
            where: {
              accountId: { in: employeeIds },
              attendanceDate,
              isVoided: false,
            },
          });
    const recordByAccount = new Map(records.map((r) => [r.accountId, r]));

    const canViewFullDetail = can(currentUser, 'checkin.manage');

    let rows = employees.map((employee) => {
      const record = recordByAccount.get(employee.id);
      let checkin = record ? toRecordResponse(record) : null;
      const isSelf = employee.id === currentUser.id;
      if (checkin && !canViewFullDetail && !isSelf) {
        checkin = redactRecordResponse(checkin);
      }
      return {
        account_id: employee.id,
        full_name: employee.fullName,
        avatar_url: employee.avatarUrl,
        role: employee.role,
        position: employee.position,
        team_id: employee.teamId,
        team_name: employee.team?.name ?? null,
        checkin,
      };
    });

    if (query.status_filter && query.status_filter !== 'all') {
      rows = rows.filter((row) => {
        if (query.status_filter === 'checked_in') return row.checkin !== null;
        if (query.status_filter === 'not_checked_in')
          return row.checkin === null;
        return row.checkin?.status === query.status_filter;
      });
    }

    // Không phân trang (yêu cầu trực tiếp người dùng, 2026-07-15: "bỏ luôn
    // cái trang và lựa chọn số dòng này đi, hiện 1 trang thôi" — quy mô chỉ
    // vài chục nhân viên/ngày, phân trang là thừa) — trả toàn bộ 1 lần.
    return { date: query.date, employees: rows };
  }

  /** Mục 3, yêu cầu người dùng: Sale/MKT chỉ xem chính mình; Leader chỉ nhóm mình; Admin/Quản lý toàn bộ (khớp attendance.service.ts). */
  private async resolveEmployeeWhere(
    query: ListCheckinQueryDto,
    currentUser: AuthenticatedUser,
  ): Promise<Prisma.AccountWhereInput> {
    const viewAll = can(currentUser, 'attendance.view_all');
    if (!viewAll && !can(currentUser, 'attendance.view_team')) {
      return { id: currentUser.id, role: { notIn: NO_CHECKIN_ROLES } };
    }
    if (!viewAll) {
      const account = await this.prisma.account.findUnique({
        where: { id: currentUser.id },
      });
      return {
        role: { notIn: NO_CHECKIN_ROLES },
        teamId: account?.teamId ?? NO_MATCH_UUID,
        ...(query.account_id ? { id: query.account_id } : {}),
        status: 'active',
      };
    }
    // admin/manager
    return {
      role: { notIn: NO_CHECKIN_ROLES },
      ...(query.team_id ? { teamId: query.team_id } : {}),
      ...(query.account_id ? { id: query.account_id } : {}),
      status: 'active',
    };
  }

  /**
   * Mục 8, yêu cầu người dùng: "Admin được Reset bản ghi Check in của nhân
   * viên trong ngày để người đó có thể Check in lại." — CHỈ Admin (không
   * cho Leader/Nhân viên tự Reset), bắt buộc lý do (ResetCheckinDto),
   * KHÔNG xóa cứng — chỉ đánh dấu `isVoided=true`, bản ghi cũ vẫn còn
   * nguyên trong DB làm lịch sử. Ghi audit log đầy đủ: Admin thực hiện,
   * nhân viên bị Reset, thời gian, lý do, ID bản ghi cũ.
   */
  async reset(
    recordId: string,
    reason: string,
    currentUser: AuthenticatedUser,
  ): Promise<{ success: true }> {
    if (!can(currentUser, 'checkin.manage')) {
      throw new ForbiddenException('Chỉ Admin/Quản lý được Reset Check in');
    }

    const record = await this.prisma.checkinRecord.findUnique({
      where: { id: recordId },
    });
    if (!record || record.isVoided) {
      throw new NotFoundException(
        'Không tìm thấy bản ghi Check in đang hoạt động để Reset',
      );
    }

    const now = new Date();
    await this.prisma.checkinRecord.update({
      where: { id: recordId },
      data: {
        isVoided: true,
        voidedAt: now,
        voidedById: currentUser.id,
        voidReason: reason.trim(),
      },
    });

    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: 'update',
      entityType: 'checkin_record',
      entityId: recordId,
      fieldChanged: 'is_voided',
      oldValue: 'false',
      newValue: `true (nhân viên bị Reset: ${record.accountId}, lý do: ${reason.trim()})`,
    });

    // Reset → bỏ ô ✓ / ½ phần mềm đã tự chấm cho ngày đó (user yêu cầu 2026-11-30).
    // Chỉ xoá ô do phần mềm chấm (đúng ghi chú tự động); ô sửa tay giữ nguyên.
    const removed = await this.prisma.attendanceRecord.deleteMany({
      where: {
        accountId: record.accountId,
        date: record.attendanceDate,
        OR: [
          { status: 'present', note: AUTO_ATTENDANCE_NOTE },
          { status: 'half', note: AUTO_HALF_DAY_NOTE },
        ],
      },
    });
    if (removed.count > 0) {
      await this.auditLog.log({
        accountId: currentUser.id,
        actionType: 'delete',
        entityType: 'attendance_record',
        entityId: record.accountId,
        fieldChanged: 'checkin_auto',
        oldValue: `${record.attendanceDate.toISOString().slice(0, 10)}: ô công tự chấm theo Check in`,
      });
    }

    return { success: true };
  }

  /**
   * Yêu cầu trực tiếp người dùng (2026-07-16): Admin xem xét thủ công 1 bản
   * ghi Check in đang "Ngoài công ty"/"Cần xác minh" (vd GPS kém chính xác
   * nhưng Admin xác nhận nhân viên có mặt thật) và CHUYỂN THẲNG sang "Hợp
   * lệ" — KHÁC Reset (không hủy bản ghi, không cho Check in lại), chỉ đổi
   * field `status`, giữ nguyên toàn bộ dữ liệu GPS/IP/thiết bị gốc làm bằng
   * chứng. Idempotent nếu bản ghi đã "Hợp lệ" — không ghi audit log thừa.
   */
  async approveAsValid(
    recordId: string,
    currentUser: AuthenticatedUser,
  ): Promise<CheckinRecordResponseDto> {
    if (!can(currentUser, 'checkin.manage')) {
      throw new ForbiddenException(
        'Chỉ Admin/Quản lý được xác nhận trạng thái Check in',
      );
    }

    const record = await this.prisma.checkinRecord.findUnique({
      where: { id: recordId },
    });
    if (!record || record.isVoided) {
      throw new NotFoundException(
        'Không tìm thấy bản ghi Check in đang hoạt động',
      );
    }

    // Đã hợp lệ + đúng giờ → không có gì để duyệt.
    if (record.status === 'valid' && !record.lateMinutes) {
      return toRecordResponse(record);
    }

    // Duyệt hợp lệ (2026-11-30, user): ngoài vị trí / cần xác minh / đi muộn
    // đều thành "hợp lệ, đúng giờ" như check in bình thường — bảng phần mềm
    // hiện ✓ và tick công bảng thủ công. Số phút muộn cũ ghi lại ở Nhật ký.
    const updated = await this.prisma.checkinRecord.update({
      where: { id: recordId },
      data: {
        status: 'valid',
        lateMinutes: record.lateMinutes ? 0 : record.lateMinutes,
      },
    });

    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: 'update',
      entityType: 'checkin_record',
      entityId: recordId,
      fieldChanged: 'status',
      oldValue: `${record.status}${record.lateMinutes ? `, muộn ${record.lateMinutes} phút` : ''}`,
      newValue: `valid (Admin xác nhận thủ công, nhân viên: ${record.accountId})`,
    });

    // Admin đã xác nhận có mặt → tick 1 công nếu ô còn trống (ô ½ tự động → 1 công).
    await this.autoMark(
      record.accountId,
      record.attendanceDate,
      currentUser.id,
      'present',
    );

    return toRecordResponse(updated);
  }

  /**
   * Yêu cầu trực tiếp người dùng (2026-07-16): cột "Ghi chú" ở trang quản lý
   * Check in GPS — ghi chú tự do của Admin, sửa được nhiều lần (KHÁC
   * voidReason ở reset() — lý do bắt buộc, chỉ ghi 1 lần lúc Reset). Không
   * chặn theo isVoided (khác reset()/approveAsValid()) — Admin vẫn có thể
   * ghi chú thêm cho 1 bản ghi đã bị Reset (vd giải thích thêm bối cảnh).
   * Rỗng sau khi trim -> lưu null (xóa ghi chú), khớp quy ước các field text
   * tùy chọn khác trong hệ thống (vd Lead.mktNote).
   */
  async updateNote(
    recordId: string,
    note: string,
    currentUser: AuthenticatedUser,
  ): Promise<CheckinRecordResponseDto> {
    if (!can(currentUser, 'checkin.manage')) {
      throw new ForbiddenException(
        'Chỉ Admin/Quản lý được sửa ghi chú Check in',
      );
    }

    const record = await this.prisma.checkinRecord.findUnique({
      where: { id: recordId },
    });
    if (!record) {
      throw new NotFoundException('Không tìm thấy bản ghi Check in');
    }

    const trimmed = note.trim();
    const updated = await this.prisma.checkinRecord.update({
      where: { id: recordId },
      data: { note: trimmed || null },
    });

    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: 'update',
      entityType: 'checkin_record',
      entityId: recordId,
      fieldChanged: 'note',
      oldValue: record.note ?? '',
      newValue: trimmed,
    });

    return toRecordResponse(updated);
  }
}
