import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProjectExportPackageResponse } from '@ag-go-video-editor/shared';
import type { AssetEntity } from '../assets/entities/asset.entity';
import { FfmpegService } from '../ffmpeg/ffmpeg.service';
import {
  ProjectExportSourcesService,
  type ExportPackage,
  type ExportPackageFile,
} from '../project-export/project-export-sources.service';
import { StorageService } from '../storage/storage.service';
import { toCapcutTimeline } from './capcut-timeline';
import { buildCapcutPackage, CapcutExportError, validateTimeline, type Timeline } from './core';

interface PreparedExport {
  timeline: Timeline;
  assets: Map<string, AssetEntity>;
}

const blankCoverLongSide = 640;

function toEvenSize(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

@Injectable()
export class CapcutExportService {
  private readonly logger = new Logger(CapcutExportService.name);

  constructor(
    private readonly exportSources: ProjectExportSourcesService,
    private readonly storageService: StorageService,
    private readonly ffmpegService: FfmpegService,
  ) {}

  // Web gọi trước khi tải để báo lỗi ngay trên trang thay vì tải về một tệp lỗi.
  async checkExport(projectId: string): Promise<void> {
    await this.prepareExport(projectId);
  }

  async createExport(projectId: string, signal?: AbortSignal): Promise<ExportPackageFile> {
    return this.exportSources.createPackageStream(
      await this.buildPackage(projectId),
      signal,
      `Dự án ${projectId} (CapCut)`,
    );
  }

  async createPackage(projectId: string): Promise<ProjectExportPackageResponse> {
    return this.exportSources.createPackageResponse(await this.buildPackage(projectId));
  }

  private async prepareExport(projectId: string): Promise<PreparedExport> {
    const { project, assets: assetsById } = await this.exportSources.loadProject(projectId);

    try {
      const timeline = toCapcutTimeline(project, assetsById);
      validateTimeline(timeline);
      return { timeline, assets: assetsById };
    } catch (error) {
      if (error instanceof CapcutExportError) {
        throw new BadRequestException(error.message);
      }

      throw error;
    }
  }

  private async buildPackage(projectId: string): Promise<ExportPackage> {
    const { timeline, assets } = await this.prepareExport(projectId);
    const assetsByFile = new Map(
      timeline.assets.flatMap((item) => {
        const asset = assets.get(item.id);
        return asset ? [[item.file, asset] as const] : [];
      }),
    );
    const findAsset = (file: string): AssetEntity => {
      const asset = assetsByFile.get(file);

      if (!asset) {
        throw new CapcutExportError(`Không tìm thấy tệp media ${file}.`);
      }

      return asset;
    };
    const capcutPackage = await buildCapcutPackage(timeline, {
      cover: await this.createCover(timeline, assets),
      mediaSource: { size: async (file) => Number(findAsset(file).sizeBytes) },
    });

    return {
      fileName: `${timeline.name}.zip`,
      files: capcutPackage.files,
      media: capcutPackage.media.map((item) => ({ path: item.path, asset: findAsset(item.file) })),
    };
  }

  // Ảnh bìa lấy thumbnail của video đầu tiên; dự án chỉ có ảnh/chữ hoặc thiếu thumbnail dùng nền đen.
  private async createCover(timeline: Timeline, assets: Map<string, AssetEntity>): Promise<Buffer> {
    const thumbnailKey = timeline.assets
      .map((item) => assets.get(item.id)?.thumbnailKey)
      .find((key) => key);

    if (thumbnailKey) {
      try {
        return Buffer.from(await this.storageService.readObject(thumbnailKey));
      } catch {
        this.logger.warn('Không đọc được thumbnail làm ảnh bìa CapCut, dùng nền đen');
      }
    }

    return this.createBlankCover(timeline.canvas);
  }

  private async createBlankCover(canvas: Timeline['canvas']): Promise<Buffer> {
    const ratio = blankCoverLongSide / Math.max(canvas.width, canvas.height);
    const temporaryDirectory = await mkdtemp(join(tmpdir(), 'ag-go-video-capcut-cover-'));

    try {
      const outputPath = join(temporaryDirectory, 'cover.jpg');
      await this.ffmpegService.createBlankImage({
        outputPath,
        width: toEvenSize(canvas.width * ratio),
        height: toEvenSize(canvas.height * ratio),
      });
      return await readFile(outputPath);
    } finally {
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
  }
}
