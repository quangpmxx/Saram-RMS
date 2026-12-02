import { Module } from '@nestjs/common';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { LateCheckinReportService } from './late-checkin-report.service';
import { LatePenaltyController } from './late-penalty.controller';
import { LatePenaltyService } from './late-penalty.service';

@Module({
  imports: [AuditLogModule, RealtimeModule],
  controllers: [LatePenaltyController],
  providers: [LatePenaltyService, LateCheckinReportService],
  exports: [LatePenaltyService],
})
export class LatePenaltyModule {}
