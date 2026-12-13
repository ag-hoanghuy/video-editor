import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Repository } from 'typeorm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FfmpegService } from '../ffmpeg/ffmpeg.service';
import type { StorageService } from '../storage/storage.service';
import { AssetThumbnailsService } from './asset-thumbnails.service';
import type { AssetEntity } from './entities/asset.entity';

const signedUrl = 'https://bucket.example/signed?X-Amz-Signature=secret';

function createAsset(changes: Partial<AssetEntity> = {}): AssetEntity {
  return {
    id: 'asset-1',
    kind: 'video',
    filename: 'clip.mp4',
    contentType: 'video/mp4',
    sizeBytes: '1024',
    storageKey: 'video-editor/assets/asset-1/original.mp4',
    status: 'ready',
    durationSeconds: 4,
    width: 1920,
    height: 1080,
    videoCodec: 'h264',
    thumbnailKey: null,
    proxyKey: null,
    proxyStatus: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...changes,
  };
}

function setup(options: { failExtraction?: boolean; missing?: AssetEntity[] } = {}) {
  const outputPaths: string[] = [];
  const assets = {
    update: vi.fn(async () => undefined),
    findBy: vi.fn(async () => options.missing ?? []),
  };
  const storage = {
    createPresignedGetUrl: vi.fn(async () => ({ url: signedUrl, expiresIn: 900 })),
    uploadFile: vi.fn<(options: { objectKey: string }) => Promise<void>>(async () => undefined),
  };
  const ffmpeg = {
    extractVideoThumbnail: vi.fn(async ({ outputPath }: { outputPath: string }) => {
      outputPaths.push(outputPath);

      if (options.failExtraction) {
        throw new Error(`ffmpeg xử lý thất bại: ${signedUrl}: Invalid data`);
      }

      await writeFile(outputPath, 'jpeg');
    }),
  };
  const service = new AssetThumbnailsService(
    assets as unknown as Repository<AssetEntity>,
    storage as unknown as StorageService,
    ffmpeg as unknown as FfmpegService,
  );

  return { assets, storage, ffmpeg, service, outputPaths };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AssetThumbnailsService.createThumbnail', () => {
  it('cắt khung hình ở giây thứ 0,4 của video 4 giây, tải lên R2 và lưu key', async () => {
    const context = setup();
    const asset = createAsset();

    await context.service.createThumbnail(asset);

    expect(context.ffmpeg.extractVideoThumbnail).toHaveBeenCalledWith(
      expect.objectContaining({ input: signedUrl, atSeconds: 0.4, maximumSize: 480 }),
    );
    expect(context.storage.uploadFile).toHaveBeenCalledWith(
      expect.objectContaining({
        contentType: 'image/jpeg',
        objectKey: 'video-editor/assets/asset-1/thumbnail.jpg',
      }),
    );
    expect(context.assets.update).toHaveBeenCalledWith(
      { id: 'asset-1' },
      { thumbnailKey: 'video-editor/assets/asset-1/thumbnail.jpg' },
    );
    expect(asset.thumbnailKey).toBe('video-editor/assets/asset-1/thumbnail.jpg');
    expect(existsSync(dirname(context.outputPaths[0] ?? ''))).toBe(false);
  });

  it('video dài lấy khung hình tại giây thứ 1', async () => {
    const context = setup();

    await context.service.createThumbnail(createAsset({ durationSeconds: 195 }));

    expect(context.ffmpeg.extractVideoThumbnail).toHaveBeenCalledWith(
      expect.objectContaining({ atSeconds: 1 }),
    );
  });

  it('bỏ qua ảnh và asset chưa sẵn sàng', async () => {
    const context = setup();

    await context.service.createThumbnail(createAsset({ kind: 'image' }));
    await context.service.createThumbnail(createAsset({ status: 'uploading' }));

    expect(context.ffmpeg.extractVideoThumbnail).not.toHaveBeenCalled();
  });

  it('ffmpeg lỗi thì không ném lỗi, không lưu key, không log URL ký và dọn thư mục tạm', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const context = setup({ failExtraction: true });
    const asset = createAsset();

    await expect(context.service.createThumbnail(asset)).resolves.toBeUndefined();

    expect(context.assets.update).not.toHaveBeenCalled();
    expect(asset.thumbnailKey).toBeNull();
    expect(warn.mock.calls.flat().join(' ')).not.toContain('X-Amz-Signature');
    expect(existsSync(dirname(context.outputPaths[0] ?? ''))).toBe(false);
  });
});

describe('AssetThumbnailsService.backfillMissingThumbnails', () => {
  it('chỉ tạo cho video sẵn sàng còn thiếu thumbnail, lần lượt từng video', async () => {
    const missing = [createAsset({ id: 'a' }), createAsset({ id: 'b' })];
    const context = setup({ missing });

    await context.service.backfillMissingThumbnails();

    expect(context.assets.findBy).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'video', status: 'ready' }),
    );
    expect(context.storage.uploadFile.mock.calls.map(([options]) => options.objectKey)).toEqual([
      'video-editor/assets/a/thumbnail.jpg',
      'video-editor/assets/b/thumbnail.jpg',
    ]);
  });
});
