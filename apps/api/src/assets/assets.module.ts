import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FfmpegModule } from '../ffmpeg/ffmpeg.module';
import { ProjectsModule } from '../projects/projects.module';
import { StorageModule } from '../storage/storage.module';
import { ASSET_UPLOAD_CONFIG, loadAssetUploadConfig } from './asset-upload.config';
import { AssetPreviewProxiesService } from './asset-preview-proxies.service';
import { AssetThumbnailsService } from './asset-thumbnails.service';
import { AssetUploadsService } from './asset-uploads.service';
import { AssetsController } from './assets.controller';
import { AssetsService } from './assets.service';
import { AssetUploadSessionEntity } from './entities/asset-upload-session.entity';
import { AssetEntity } from './entities/asset.entity';
import { ProjectAssetsController } from './project-assets.controller';

@Module({
  imports: [
    StorageModule,
    FfmpegModule,
    ProjectsModule,
    TypeOrmModule.forFeature([AssetEntity, AssetUploadSessionEntity]),
  ],
  controllers: [AssetsController, ProjectAssetsController],
  providers: [
    {
      provide: ASSET_UPLOAD_CONFIG,
      inject: [ConfigService],
      useFactory: loadAssetUploadConfig,
    },
    AssetsService,
    AssetPreviewProxiesService,
    AssetThumbnailsService,
    AssetUploadsService,
  ],
})
export class AssetsModule {}
