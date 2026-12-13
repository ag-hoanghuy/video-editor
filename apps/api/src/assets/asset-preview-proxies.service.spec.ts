import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Repository } from 'typeorm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FfmpegService } from '../ffmpeg/ffmpeg.service';
import type { StorageService } from '../storage/storage.service';
import { AssetPreviewProxiesService } from './asset-preview-proxies.service';
import type { AssetEntity } from './entities/asset.entity';

const signedUrl = 'https://bucket.example/signed?X-Amz-Signature=secret';

function atom(type: string, size: number): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setUint32(0, size);
  bytes.set(
    [...type].map((character) => character.charCodeAt(0)),
    4,
  );
  return bytes;
}

const faststartHeader = new Uint8Array([
  ...atom('ftyp', 8),
  ...atom('moov', 8),
  ...atom('mdat', 8),
]);
const moovAtEndHeader = new Uint8Array([...atom('ftyp', 8), ...atom('mdat', 1000)]);

function createAsset(changes: Partial<AssetEntity> = {}): AssetEntity {
  return {
    id: 'asset-1',
    kind: 'video',
    filename: 'clip.mp4',
    contentType: 'video/mp4',
    sizeBytes: String(20_000_000),
    storageKey: 'video-editor/assets/asset-1/original.mp4',
    status: 'ready',
    durationSeconds: 60,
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

function setup(
  options: {
    rows?: AssetEntity[];
    header?: Uint8Array;
    failTranscode?: boolean;
    deleteDuringTranscode?: boolean;
  } = {},
) {
  const rows = new Map((options.rows ?? []).map((row) => [row.id, { ...row }]));
  const outputPaths: string[] = [];
  const assets = {
    rows,
    findOneBy: vi.fn(async ({ id }: { id: string }) => {
      const row = rows.get(id);
      return row ? { ...row } : null;
    }),
    findBy: vi.fn(async (where: { proxyStatus: unknown }) =>
      [...rows.values()].filter((row) =>
        typeof where.proxyStatus === 'string'
          ? row.proxyStatus === where.proxyStatus
          : row.proxyStatus === null,
      ),
    ),
    update: vi.fn(async ({ id }: { id: string }, changes: Partial<AssetEntity>) => {
      const row = rows.get(id);

      if (!row) {
        return { affected: 0 };
      }

      Object.assign(row, changes);
      return { affected: 1 };
    }),
  };
  const storage = {
    readObjectStart: vi.fn(async () => options.header ?? faststartHeader),
    downloadObjectToFile: vi.fn(async (_key: string, filePath: string) => {
      await writeFile(filePath, 'source');
    }),
    uploadFile: vi.fn<(options: { objectKey: string }) => Promise<void>>(async () => undefined),
    deleteObject: vi.fn(async () => undefined),
  };
  const ffmpeg = {
    createPreviewProxy: vi.fn(async ({ outputPath }: { outputPath: string }) => {
      outputPaths.push(outputPath);

      if (options.deleteDuringTranscode) {
        rows.clear();
      }

      if (options.failTranscode) {
        throw new Error(`ffmpeg xử lý thất bại: ${signedUrl}: Invalid data`);
      }

      await writeFile(outputPath, 'mp4');
    }),
  };
  const service = new AssetPreviewProxiesService(
    assets as unknown as Repository<AssetEntity>,
    storage as unknown as StorageService,
    ffmpeg as unknown as FfmpegService,
  );

  return { assets, storage, ffmpeg, service, outputPaths };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AssetPreviewProxiesService.evaluate', () => {
  it('video nhẹ, faststart thì không cần proxy', async () => {
    const asset = createAsset();
    const context = setup({ rows: [asset] });

    await context.service.evaluate(asset);

    expect(asset.proxyStatus).toBe('not_needed');
    expect(context.storage.readObjectStart).toHaveBeenCalledWith(asset.storageKey, 64 * 1024);
    expect(context.ffmpeg.createPreviewProxy).not.toHaveBeenCalled();
  });

  it('video 4K được đưa vào hàng đợi và tạo proxy 720p rồi tải lên R2', async () => {
    const asset = createAsset({ width: 2160, height: 3840 });
    const context = setup({ rows: [asset] });

    await context.service.evaluate(asset);
    expect(asset.proxyStatus).toBe('pending');

    await vi.waitFor(() => expect(context.assets.rows.get('asset-1')?.proxyStatus).toBe('ready'));
    const [downloadedKey, sourcePath] = context.storage.downloadObjectToFile.mock.calls[0] ?? [];
    expect(downloadedKey).toBe(asset.storageKey);
    expect(context.ffmpeg.createPreviewProxy).toHaveBeenCalledWith(
      expect.objectContaining({ input: sourcePath, maximumShortSide: 720, maximumBitrate: '3M' }),
    );
    expect(context.storage.uploadFile).toHaveBeenCalledWith(
      expect.objectContaining({
        contentType: 'video/mp4',
        objectKey: 'video-editor/assets/asset-1/proxy.mp4',
      }),
    );
    expect(context.assets.rows.get('asset-1')?.proxyKey).toBe(
      'video-editor/assets/asset-1/proxy.mp4',
    );
    expect(existsSync(dirname(context.outputPaths[0] ?? ''))).toBe(false);
  });

  it('moov nằm cuối file thì cũng cần proxy', async () => {
    const asset = createAsset();
    const context = setup({ rows: [asset], header: moovAtEndHeader });

    await context.service.evaluate(asset);

    expect(asset.proxyStatus).toBe('pending');
  });

  it('bỏ qua ảnh', async () => {
    const context = setup();

    await context.service.evaluate(createAsset({ kind: 'image' }));

    expect(context.storage.readObjectStart).not.toHaveBeenCalled();
  });
});

describe('AssetPreviewProxiesService tạo proxy', () => {
  it('ffmpeg lỗi thì đánh dấu failed, không log URL ký tạm và dọn thư mục tạm', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const asset = createAsset({ videoCodec: 'hevc' });
    const context = setup({ rows: [asset], failTranscode: true });

    await context.service.evaluate(asset);

    await vi.waitFor(() => expect(context.assets.rows.get('asset-1')?.proxyStatus).toBe('failed'));
    expect(warn.mock.calls.flat().join(' ')).not.toContain('X-Amz-Signature');
    expect(existsSync(dirname(context.outputPaths[0] ?? ''))).toBe(false);
  });

  it('asset bị xóa trong lúc chuyển mã thì xóa luôn proxy vừa tải lên', async () => {
    const asset = createAsset({ videoCodec: 'hevc' });
    const context = setup({ rows: [asset], deleteDuringTranscode: true });

    await context.service.evaluate(asset);

    await vi.waitFor(() =>
      expect(context.storage.deleteObject).toHaveBeenCalledWith(
        'video-editor/assets/asset-1/proxy.mp4',
      ),
    );
  });

  it('khởi động lại thì đánh giá bù asset cũ và tạo tiếp proxy đang dở, lần lượt từng video', async () => {
    const context = setup({
      rows: [
        createAsset({ id: 'old', videoCodec: 'hevc' }),
        createAsset({ id: 'interrupted', proxyStatus: 'pending' }),
        createAsset({ id: 'light', proxyStatus: 'not_needed' }),
      ],
    });

    await context.service.resumePendingProxies();

    await vi.waitFor(() =>
      expect(context.storage.uploadFile.mock.calls.map(([options]) => options.objectKey)).toEqual([
        'video-editor/assets/old/proxy.mp4',
        'video-editor/assets/interrupted/proxy.mp4',
      ]),
    );
    expect(context.assets.rows.get('light')?.proxyStatus).toBe('not_needed');
  });
});
