import type { ProjectExportPackageResponse } from '@ag-go-video-editor/shared';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import type { AssetEntity } from '../assets/entities/asset.entity';
import { FfmpegService, type MediaAudioInfo } from '../ffmpeg/ffmpeg.service';
import { getEditorFontPackageFiles } from '../fonts/editor-fonts';
import {
  ProjectExportSourcesService,
  type ExportPackage,
  type ExportPackageFile,
  type ExportProject,
} from '../project-export/project-export-sources.service';
import { StorageService } from '../storage/storage.service';
import {
  PremiereExportError,
  toPremiereSequence,
  type PremiereSequence,
} from './premiere-sequence';
import { buildPremiereXml, premiereMediaDirectory } from './premiere-xml';

const premiereFontsDirectory = 'fonts';

function getSequenceFontIds(sequence: PremiereSequence): string[] {
  return sequence.tracks.flatMap((track) =>
    track.items.flatMap((item) => (item.type === 'text' && item.text.font ? [item.text.font] : [])),
  );
}

function guideText(packageName: string): string {
  return [
    'GÓI DỰNG ADOBE PREMIERE PRO',
    '',
    'Gói này chứa bản dựng (video, ảnh, chữ trên nhiều track) và toàn bộ media gốc.',
    '',
    'CÁCH MỞ',
    '1. Giải nén ZIP này ra thư mục bất kỳ.',
    '2. Mở Adobe Premiere Pro, tạo hoặc mở một dự án.',
    '3. Chọn File > Import (Ctrl+I), chọn tệp',
    `   ${packageName}\\${packageName}.xml`,
    '4. Premiere tạo một sequence cùng tên dự án trong bảng Project; bấm đúp để mở.',
    '',
  ].join('\r\n');
}

@Injectable()
export class PremiereExportService {
  private readonly logger = new Logger(PremiereExportService.name);

  constructor(
    private readonly exportSources: ProjectExportSourcesService,
    private readonly storageService: StorageService,
    private readonly ffmpegService: FfmpegService,
  ) {}

  // Web gọi trước khi tải để báo lỗi ngay trên trang; chưa đọc âm thanh để kiểm nhanh.
  async checkExport(projectId: string): Promise<void> {
    this.toSequence(await this.exportSources.loadProject(projectId), new Map());
  }

  async createExport(projectId: string, signal?: AbortSignal): Promise<ExportPackageFile> {
    return this.exportSources.createPackageStream(
      await this.buildPackage(projectId),
      signal,
      `Dự án ${projectId} (Premiere)`,
    );
  }

  async createPackage(projectId: string): Promise<ProjectExportPackageResponse> {
    return this.exportSources.createPackageResponse(await this.buildPackage(projectId));
  }

  private async buildPackage(projectId: string): Promise<ExportPackage> {
    const source = await this.exportSources.loadProject(projectId);
    const sequence = this.toSequence(source, await this.probeAudio(source.assets));
    const root = sequence.packageName;
    const fonts = await Promise.all(
      getEditorFontPackageFiles(getSequenceFontIds(sequence)).map(async (file) => ({
        path: `${root}/${premiereFontsDirectory}/${basename(file)}`,
        data: await readFile(file),
      })),
    );

    return {
      fileName: `${root}-Premiere.zip`,
      files: [
        { path: 'HUONG-DAN.txt', data: guideText(root) },
        { path: `${root}/${root}.xml`, data: buildPremiereXml(sequence) },
        ...fonts,
      ],
      media: sequence.media.flatMap((item) => {
        const asset = source.assets.get(item.assetId);
        return asset ? [{ path: `${root}/${premiereMediaDirectory}/${item.file}`, asset }] : [];
      }),
    };
  }

  private toSequence(
    { project, assets }: ExportProject,
    audioByAssetId: Map<string, MediaAudioInfo | null>,
  ): PremiereSequence {
    try {
      return toPremiereSequence(project, assets, audioByAssetId);
    } catch (error) {
      if (error instanceof PremiereExportError) {
        throw new BadRequestException(error.message);
      }

      throw error;
    }
  }

  // ffprobe chỉ đọc phần đầu tệp qua URL ký tạm; đọc lỗi thì video xuất không kèm tiếng thay vì hỏng cả gói.
  private async probeAudio(
    assets: Map<string, AssetEntity>,
  ): Promise<Map<string, MediaAudioInfo | null>> {
    const entries = await Promise.all(
      [...assets.values()]
        .filter((asset) => asset.kind !== 'image')
        .map(async (asset) => {
          try {
            const { url } = await this.storageService.createPresignedGetUrl(asset.storageKey);
            return [asset.id, await this.ffmpegService.probeAudio(url)] as const;
          } catch {
            this.logger.warn(`Asset ${asset.id}: không đọc được thông tin âm thanh`);
            return [asset.id, null] as const;
          }
        }),
    );

    return new Map(entries);
  }
}
