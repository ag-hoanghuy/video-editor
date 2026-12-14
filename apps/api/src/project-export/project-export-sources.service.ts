import type { ProjectExportPackageResponse, ProjectResponse } from '@ag-go-video-editor/shared';
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import archiver from 'archiver';
import type { ServerResponse } from 'node:http';
import type { Readable } from 'node:stream';
import { In, type Repository } from 'typeorm';
import { AssetEntity } from '../assets/entities/asset.entity';
import { ProjectsService } from '../projects/projects.service';
import { StorageService } from '../storage/storage.service';

export interface ExportProject {
  project: ProjectResponse;
  // Chỉ gồm tệp sẵn sàng; clip trỏ tới tệp đã xóa/lỗi sẽ bị bên dựng gói báo lỗi.
  assets: Map<string, AssetEntity>;
}

// Danh sách tệp của một gói xuất; cùng một danh sách cho ZIP máy chủ ghép và gói trình duyệt tự ghép.
export interface ExportPackage {
  fileName: string;
  files: Array<{ path: string; data: Buffer | string }>;
  media: Array<{ path: string; asset: AssetEntity }>;
}

export interface ExportPackageFile {
  fileName: string;
  stream: Readable;
}

// 'close' cũng đến khi tải xong; chỉ báo hủy khi kết nối đóng lúc chưa gửi hết.
export function abortWhenResponseClosesEarly(response: ServerResponse): AbortSignal {
  const cancelled = new AbortController();
  response.on('close', () => {
    if (!response.writableFinished) {
      cancelled.abort();
    }
  });
  return cancelled.signal;
}

@Injectable()
export class ProjectExportSourcesService {
  private readonly logger = new Logger(ProjectExportSourcesService.name);

  constructor(
    private readonly projectsService: ProjectsService,
    @InjectRepository(AssetEntity) private readonly assets: Repository<AssetEntity>,
    private readonly storageService: StorageService,
  ) {}

  async loadProject(projectId: string): Promise<ExportProject> {
    const project = await this.projectsService.getProject(projectId);
    const assetIds = [
      ...new Set(
        project.timeline.tracks.flatMap((track) =>
          track.clips.flatMap((clip) => (clip.assetId ? [clip.assetId] : [])),
        ),
      ),
    ];
    const assets =
      assetIds.length > 0 ? await this.assets.findBy({ id: In(assetIds), status: 'ready' }) : [];

    return { project, assets: new Map(assets.map((asset) => [asset.id, asset])) };
  }

  // Trình duyệt không ghi thẳng xuống ổ được thì máy chủ kéo media từ R2 và ghép ZIP gửi về.
  createPackageStream(
    exportPackage: ExportPackage,
    signal: AbortSignal | undefined,
    label: string,
  ): ExportPackageFile {
    const sources: Readable[] = [];
    const archive = archiver('zip', { zlib: { level: 9 } });

    for (const file of exportPackage.files) {
      archive.append(file.data, { name: file.path });
    }

    // Video/ảnh vốn đã nén nên lưu nguyên, không tốn CPU nén lại.
    for (const item of exportPackage.media) {
      archive.append(this.openAssetStream(item.asset, sources), { name: item.path, store: true });
    }

    void archive.finalize().catch((error: Error) => archive.destroy(error));
    this.guardPackageStream(archive, sources, signal, label);
    return { fileName: exportPackage.fileName, stream: archive };
  }

  // Trình duyệt tự ghép ZIP: media tải thẳng từ R2, URL dùng thời hạn dài như URL xem để gói lớn không hết hạn giữa chừng.
  async createPackageResponse(exportPackage: ExportPackage): Promise<ProjectExportPackageResponse> {
    return {
      fileName: exportPackage.fileName,
      files: exportPackage.files.map((file) => ({
        path: file.path,
        contentBase64: Buffer.from(file.data).toString('base64'),
      })),
      media: await Promise.all(
        exportPackage.media.map(async (item) => ({
          path: item.path,
          url: await this.storageService.createPresignedContentUrl(item.asset.storageKey),
          sizeBytes: Number(item.asset.sizeBytes),
        })),
      ),
    };
  }

  // Ghi lại mọi luồng đã mở để hủy cùng lúc khi người tải ngắt.
  private openAssetStream(asset: AssetEntity, openedSources: Readable[]): Readable {
    const source = this.storageService.openObjectStream(asset.storageKey);
    openedSources.push(source);
    return source;
  }

  /*
   * Nest chỉ nghe lỗi đầu tiên của stream trả về; lỗi lặp lại (vd. R2 ngắt giữa chừng) không được làm sập
   * tiến trình. signal báo người tải đã ngắt: hủy ngay gói và các kết nối R2 thay vì để treo tới khi R2 tự cắt.
   */
  private guardPackageStream(
    stream: Readable,
    openedSources: Readable[],
    signal: AbortSignal | undefined,
    label: string,
  ): void {
    stream.on('error', () => this.logger.warn(`${label}: gói xuất dừng giữa chừng`));
    const abort = () => {
      openedSources.forEach((source) => source.destroy());
      stream.destroy();
    };

    if (signal?.aborted) {
      abort();
    } else {
      signal?.addEventListener('abort', abort, { once: true });
    }
  }
}
