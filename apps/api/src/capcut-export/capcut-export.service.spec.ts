import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import type { ProjectResponse, ProjectTimeline } from '@ag-go-video-editor/shared';
import { writeFile } from 'node:fs/promises';
import { PassThrough, Readable } from 'node:stream';
import type { Repository } from 'typeorm';
import { describe, expect, it } from 'vitest';
import { readZip } from '../../test/read-zip';
import type { AssetEntity } from '../assets/entities/asset.entity';
import type { FfmpegService } from '../ffmpeg/ffmpeg.service';
import { ProjectExportSourcesService } from '../project-export/project-export-sources.service';
import type { ProjectsService } from '../projects/projects.service';
import type { StorageService } from '../storage/storage.service';
import { CapcutExportService } from './capcut-export.service';

const projectId = '5cbf2d54-14d9-43a0-9a7c-4739c0570243';
const videoBytes = Buffer.from('VIDEO-BYTES-'.repeat(50));
const thumbnailBytes = Buffer.from('THUMBNAIL-JPEG');

const videoAsset = {
  id: '8a199cbc-55ae-4d41-8d14-84c67c0c7fc6',
  kind: 'video',
  filename: 'clip.mp4',
  sizeBytes: String(videoBytes.length),
  storageKey: 'assets/video/original.mp4',
  status: 'ready',
  durationSeconds: 10,
  width: 1920,
  height: 1080,
  thumbnailKey: 'assets/video/thumbnail.jpg',
} as AssetEntity;

function videoTimeline(assetId = videoAsset.id): ProjectTimeline {
  return {
    tracks: [
      {
        id: 'main',
        muted: false,
        clips: [{ id: 'a', kind: 'video', assetId, start: 0, trimStart: 1, trimEnd: 4 }],
      },
    ],
  };
}

function setup(
  timeline: ProjectTimeline,
  assets: AssetEntity[] = [videoAsset],
  openSource: () => Readable = () => Readable.from([videoBytes]),
) {
  const opened: string[] = [];
  const readKeys: string[] = [];
  const blankCovers: Array<{ width: number; height: number }> = [];
  const projectsService = {
    getProject: async (id: string) =>
      ({ id, name: 'Phim thử', timeline }) as unknown as ProjectResponse,
  };
  const assetRepository = {
    findBy: async () => assets.filter((asset) => asset.status === 'ready'),
  };
  const storageService = {
    readObject: async (key: string) => {
      readKeys.push(key);

      if (key !== videoAsset.thumbnailKey) {
        throw new Error('missing');
      }

      return new Uint8Array(thumbnailBytes);
    },
    openObjectStream: (key: string) => {
      opened.push(key);
      return openSource();
    },
    createPresignedContentUrl: async (key: string) => `https://r2.example.invalid/${key}?signed`,
  };
  const ffmpegService = {
    createBlankImage: async (options: { outputPath: string; width: number; height: number }) => {
      blankCovers.push({ width: options.width, height: options.height });
      await writeFile(options.outputPath, 'BLANK-JPEG');
    },
  };
  const exportSources = new ProjectExportSourcesService(
    projectsService as unknown as ProjectsService,
    assetRepository as unknown as Repository<AssetEntity>,
    storageService as unknown as StorageService,
  );
  const service = new CapcutExportService(
    exportSources,
    storageService as unknown as StorageService,
    ffmpegService as unknown as FfmpegService,
  );

  return { blankCovers, opened, readKeys, service };
}

describe('CapcutExportService', () => {
  it('tạo ZIP gồm hướng dẫn, draft, ảnh bìa từ thumbnail và tệp gốc lấy từ R2', async () => {
    const { blankCovers, opened, readKeys, service } = setup(videoTimeline());

    const file = await service.createExport(projectId);
    const zip = await readZip(file.stream);

    expect(file.fileName).toBe('Phim_thu-5cbf2d54.zip');
    expect([...zip.keys()]).toEqual([
      'HUONG-DAN.txt',
      'Phim_thu-5cbf2d54/draft_content.json',
      'Phim_thu-5cbf2d54/draft_meta_info.json',
      'Phim_thu-5cbf2d54/draft_cover.jpg',
      'Phim_thu-5cbf2d54/media/clip-8a199cbc.mp4',
    ]);
    expect(opened).toEqual([videoAsset.storageKey]);
    expect(zip.get('Phim_thu-5cbf2d54/media/clip-8a199cbc.mp4')).toEqual(videoBytes);
    const guide = zip.get('HUONG-DAN.txt')?.toString('utf8');
    expect(guide).toContain('CÁCH MỞ');
    expect(guide).toContain('Phim_thu-5cbf2d54');
    expect(guide).not.toContain('LƯU Ý');
    expect(guide?.trimEnd()).toMatch(/thoát hẳn CapCut rồi mở lại\.$/);
    expect(readKeys).toEqual([videoAsset.thumbnailKey]);
    expect(blankCovers).toEqual([]);
  });

  it('dùng ảnh bìa nền đen theo tỉ lệ khung khi dự án không có thumbnail video', async () => {
    const { blankCovers, service } = setup(
      { ...videoTimeline(), canvas: { width: 1080, height: 1920 } },
      [{ ...videoAsset, thumbnailKey: null }],
    );

    const zip = await readZip((await service.createExport(projectId)).stream);

    expect(blankCovers).toEqual([{ width: 360, height: 640 }]);
    expect(zip.has('Phim_thu-5cbf2d54/draft_cover.jpg')).toBe(true);
  });

  it('người tải ngắt giữa chừng: hủy gói ZIP và luồng R2, lỗi lặp lại sau đó không làm sập', async () => {
    const sources: PassThrough[] = [];
    // Luồng R2 giả không bao giờ kết thúc, như kết nối còn treo khi người dùng hủy tải.
    const { service } = setup(videoTimeline(), [videoAsset], () => {
      const source = new PassThrough();
      source.write(videoBytes);
      sources.push(source);
      return source;
    });
    const cancelled = new AbortController();

    const file = await service.createExport(projectId, cancelled.signal);
    file.stream.resume();
    await new Promise((resolve) => setTimeout(resolve, 50));
    cancelled.abort();

    expect(sources.length).toBe(1);
    expect(sources.every((source) => source.destroyed)).toBe(true);
    expect(file.stream.destroyed).toBe(true);
    expect(() => {
      file.stream.emit('error', new Error('aborted'));
      file.stream.emit('error', new Error('aborted'));
    }).not.toThrow();
  });

  it('gói cho trình duyệt: cùng đường dẫn và nội dung tệp nhỏ như ZIP, media là URL ký tới R2', async () => {
    const { opened, service } = setup(videoTimeline());

    const exportPackage = await service.createPackage(projectId);
    const zip = await readZip((await service.createExport(projectId)).stream);

    expect(exportPackage.fileName).toBe('Phim_thu-5cbf2d54.zip');
    expect([
      ...exportPackage.files.map((file) => file.path),
      ...exportPackage.media.map((item) => item.path),
    ]).toEqual([...zip.keys()]);
    expect(exportPackage.media).toEqual([
      {
        path: 'Phim_thu-5cbf2d54/media/clip-8a199cbc.mp4',
        url: `https://r2.example.invalid/${videoAsset.storageKey}?signed`,
        sizeBytes: videoBytes.length,
      },
    ]);
    const guide = exportPackage.files.find((file) => file.path === 'HUONG-DAN.txt');
    expect(Buffer.from(guide?.contentBase64 ?? '', 'base64')).toEqual(zip.get('HUONG-DAN.txt'));
    const cover = exportPackage.files.find((file) => file.path.endsWith('draft_cover.jpg'));
    expect(Buffer.from(cover?.contentBase64 ?? '', 'base64')).toEqual(thumbnailBytes);
    // Chỉ ZIP máy chủ ghép mới mở luồng R2; gói cho trình duyệt không kéo media qua máy chủ.
    expect(opened).toEqual([videoAsset.storageKey]);
  });

  it('kiểm tra trước báo lỗi tiếng Việt khi tệp không còn sẵn sàng', async () => {
    const { service } = setup(videoTimeline(), [{ ...videoAsset, status: 'failed' }]);

    await expect(service.checkExport(projectId)).rejects.toThrow(BadRequestException);
    await expect(service.checkExport(projectId)).rejects.toThrow(/đã bị xóa/);
  });
});
