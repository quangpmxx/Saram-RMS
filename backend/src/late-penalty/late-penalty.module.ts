import { Module } from '@nestjs/common';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { LatePenaltyController } from './late-penalty.controller';
import { LatePenaltyService } from './late-penalty.service';

@Module({
  imports: [AuditLogModule],
  controllers: [LatePenaltyController],
  providers: [LatePenaltyService],
})
export class LatePenaltyModule {}
