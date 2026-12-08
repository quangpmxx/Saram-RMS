import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_GUARD } from '@nestjs/core';
import { CapabilityGuard } from './common/guards/capability.guard';
import { PasswordChangeGuard } from './common/guards/password-change.guard';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { AuditLogModule } from './audit-log/audit-log.module';
import { AuthModule } from './auth/auth.module';
import { AccountsModule } from './accounts/accounts.module';
import { TeamsModule } from './teams/teams.module';
import { CandidatesModule } from './candidates/candidates.module';
import { ImportsModule } from './imports/imports.module';
import { CatalogModule } from './catalog/catalog.module';
import { CalendarModule } from './calendar/calendar.module';
import { CareWarehouseModule } from './care-warehouse/care-warehouse.module';
import { DistributionModule } from './distribution/distribution.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { NotificationModule } from './notification/notification.module';
import { ShuttleModule } from './shuttle/shuttle.module';
import { SaleReminderModule } from './sale-reminder/sale-reminder.module';
import { MarketingHubModule } from './marketing-hub/marketing-hub.module';
import { PancakeModule } from './pancake/pancake.module';
import { DailyReportsModule } from './daily-reports/daily-reports.module';
import { DutyRosterModule } from './duty-roster/duty-roster.module';
import { LatePenaltyModule } from './late-penalty/late-penalty.module';
import { AttendanceModule } from './attendance/attendance.module';
import { LeaveAccrualModule } from './leave-accrual/leave-accrual.module';
import { CheckinModule } from './checkin/checkin.module';
import { ReportPenaltyModule } from './report-penalty/report-penalty.module';
import { LeaveRequestsModule } from './leave-requests/leave-requests.module';
import { AnonymousFeedbackModule } from './anonymous-feedback/anonymous-feedback.module';
import { RealtimeModule } from './realtime/realtime.module';
import { BirthdayModule } from './birthday/birthday.module';
import { SalesEntryModule } from './sales-entry/sales-entry.module';
import { PayrollModule } from './payroll/payroll.module';
import { OrderManagementModule } from './order-management/order-management.module';
import { RecruitmentScheduleModule } from './recruitment-schedule/recruitment-schedule.module';
import { MediaModule } from './media/media.module';
import { ZaloHubModule } from './zalo-hub/zalo-hub.module';
import { WebsiteModule } from './website/website.module';
import { ModulePermissionModule } from './module-permission/module-permission.module';
import { AiAssistantModule } from './ai-assistant/ai-assistant.module';
import { ModulePermissionGuard } from './module-permission/module-permission.guard';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // Bộ lập lịch/worker nền — dùng cho thông báo trong ứng dụng đúng giờ
    // hẹn gọi lại (NotificationScannerService#tickInAppCallback). Các worker
    // Cột chăm sóc tự động (Phase 5) và nhắc lịch Zalo (Phase 8) đã bị gỡ bỏ
    // hẳn (2026-07-24, yêu cầu trực tiếp người dùng).
    ScheduleModule.forRoot(),
    PrismaModule,
    AuditLogModule,
    AuthModule,
    AccountsModule,
    TeamsModule,
    CandidatesModule,
    ImportsModule,
    CatalogModule,
    CalendarModule,
    CareWarehouseModule,
    DistributionModule,
    DashboardModule,
    NotificationModule,
    ShuttleModule,
    SaleReminderModule,
    MarketingHubModule,
    PancakeModule,
    DailyReportsModule,
    DutyRosterModule,
    LatePenaltyModule,
    AttendanceModule,
    LeaveAccrualModule,
    CheckinModule,
    ReportPenaltyModule,
    LeaveRequestsModule,
    AnonymousFeedbackModule,
    RealtimeModule,
    BirthdayModule,
    SalesEntryModule,
    PayrollModule,
    OrderManagementModule,
    RecruitmentScheduleModule,
    MediaModule,
    ZaloHubModule,
    WebsiteModule,
    ModulePermissionModule,
    AiAssistantModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Mặc định yêu cầu đăng nhập cho mọi route (trừ @Public()), sau đó kiểm
    // tra vai trò (@Roles()) — áp dụng toàn cục để không route nào bị quên
    // gắn guard. Thứ tự chạy theo thứ tự khai báo: JwtAuthGuard trước.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    // Bắt đổi mật khẩu (rà soát 2026-10-30) — ngay sau xác thực.
    { provide: APP_GUARD, useClass: PasswordChangeGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    // Phân quyền chi tiết (2026-11-07): route gắn @RequireCap.
    { provide: APP_GUARD, useClass: CapabilityGuard },
    // Dự án phụ — nâng cấp toàn diện (2026-07-24): "Phân quyền" phiên bản
    // đơn giản — chạy SAU RolesGuard, chỉ THÊM giới hạn (NONE/VIEW), không
    // thay thế @Roles() hiện có (xem module-permission.guard.ts).
    { provide: APP_GUARD, useClass: ModulePermissionGuard },
  ],
})
export class AppModule {}
