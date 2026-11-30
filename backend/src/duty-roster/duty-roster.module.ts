import { Module } from '@nestjs/common';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { DutyRosterController } from './duty-roster.controller';
import { DutyRosterService } from './duty-roster.service';

@Module({
  imports: [AuditLogModule],
  controllers: [DutyRosterController],
  providers: [DutyRosterService],
})
export class DutyRosterModule {}
