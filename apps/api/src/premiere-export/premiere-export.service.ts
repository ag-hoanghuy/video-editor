import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import archiver from 'archiver';
import { basename } from 'node:path';
import type { Readable } from 'node:stream';
import type { AssetEntity } from '../assets/entities/asset.entity';
import { FfmpegService, type MediaAudioInfo } from '../ffmpeg/ffmpeg.service';
import { getEditorFontPackageFiles } from '../fonts/editor-fonts';
import {
  ProjectExportSourcesService,
  type ExportProject,
} from '../project-export/project-export-sources.service';
import { StorageService } from '../storage/storage.service';
import {
  PremiereExportError,
  toPremiereSequence,
  type PremiereSequence,
} from './premiere-sequence';
import { buildPremiereXml, premiereMediaDirectory } from './premiere-xml';

export interface PremiereExportFile {
  fileName: string;
  stream: Readable;
}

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

  async createExport(projectId: string, signal?: AbortSignal): Promise<PremiereExportFile> {
    const source = await this.exportSources.loadProject(projectId);
    const sequence = this.toSequence(source, await this.probeAudio(source.assets));
    const sources: Readable[] = [];
    const archive = archiver('zip', { zlib: { level: 9 } });
    const root = sequence.packageName;

    archive.append(guideText(root), { name: 'HUONG-DAN.txt' });
    archive.append(buildPremiereXml(sequence), { name: `${root}/${root}.xml` });

    for (const item of sequence.media) {
      const asset = source.assets.get(item.assetId);

      if (asset) {
        archive.append(this.exportSources.openAssetStream(asset, sources), {
          name: `${root}/${premiereMediaDirectory}/${item.file}`,
          store: true,
        });
      }
    }

    for (const file of getEditorFontPackageFiles(getSequenceFontIds(sequence))) {
      archive.file(file, { name: `${root}/${premiereFontsDirectory}/${basename(file)}` });
    }

    void archive.finalize().catch((error: Error) => archive.destroy(error));
    this.exportSources.guardPackageStream(
      archive,
      sources,
      signal,
      `Dự án ${projectId} (Premiere)`,
    );

    return { fileName: `${root}-Premiere.zip`, stream: archive };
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
