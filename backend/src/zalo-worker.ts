import { Logger, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { PrismaModule } from './prisma/prisma.module';
import { ZaloWorkerService } from './zalo-hub/zalo-worker.service';

/**
 * Zalo Hub (2026-12-08): tiến trình riêng giữ kết nối Zalo Web của các tài khoản công ty.
 * Chạy: `node dist/src/zalo-worker` (PM2 "saram-zalo"). Không mở cổng mạng nào — nhận lệnh
 * từ CRM qua pg LISTEN/NOTIFY (xem zalo-hub/zalo-channel.ts).
 */
@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule],
  providers: [ZaloWorkerService],
})
class ZaloWorkerModule {}

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(ZaloWorkerModule);
  app.enableShutdownHooks();
  new Logger('ZaloWorker').log('Tiến trình Zalo đã chạy');
}

void bootstrap();
