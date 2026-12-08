import { Module } from '@nestjs/common';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { CandidatesModule } from '../candidates/candidates.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { ZaloHubController } from './zalo-hub.controller';
import { ZaloHubService } from './zalo-hub.service';

/** Zalo Hub (2026-12-08) — phía CRM. Tiến trình giữ kết nối Zalo chạy riêng: src/zalo-worker.ts. */
@Module({
  imports: [AuditLogModule, CandidatesModule, RealtimeModule],
  controllers: [ZaloHubController],
  providers: [ZaloHubService],
})
export class ZaloHubModule {}
