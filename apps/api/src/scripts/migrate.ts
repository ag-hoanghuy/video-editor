import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '../database/database.module';

// Chỉ khởi tạo kết nối và chạy migration của DatabaseModule, không mở HTTP hay chạy tác vụ media.
@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), DatabaseModule],
})
class MigrationModule {}

async function migrate(): Promise<void> {
  const app = await NestFactory.createApplicationContext(MigrationModule, {
    abortOnError: false,
    logger: false,
  });
  await app.close();
}

void migrate().catch(() => {
  console.error('Không chạy được migration PostgreSQL. Kiểm tra kết nối và trạng thái database.');
  process.exitCode = 1;
});
