import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { join } from 'node:path';
import { AssetsModule } from './assets/assets.module';
import { CapcutExportModule } from './capcut-export/capcut-export.module';
import { DatabaseModule } from './database/database.module';
import { FontsModule } from './fonts/fonts.module';
import { HealthModule } from './health/health.module';
import { PremiereExportModule } from './premiere-export/premiere-export.module';
import { ProjectRenderModule } from './project-render/project-render.module';
import { ProjectsModule } from './projects/projects.module';
import { RendersModule } from './renders/renders.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      envFilePath: join(__dirname, '../../../.env'),
      isGlobal: true,
    }),
    DatabaseModule,
    HealthModule,
    FontsModule,
    AssetsModule,
    ProjectsModule,
    RendersModule,
    CapcutExportModule,
    PremiereExportModule,
    ProjectRenderModule,
  ],
})
export class AppModule {}
