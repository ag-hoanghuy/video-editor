import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { FindOperator, type Repository } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FfmpegService, MediaProbeResult } from '../ffmpeg/ffmpeg.service';
import type { ProjectsService } from '../projects/projects.service';
import type { StorageService, StoredPart } from '../storage/storage.service';
import type { AssetPreviewProxiesService } from './asset-preview-proxies.service';
import type { AssetThumbnailsService } from './asset-thumbnails.service';
import { AssetUploadsService } from './asset-uploads.service';
import { AssetUploadSessionEntity } from './entities/asset-upload-session.entity';
import { AssetEntity } from './entities/asset.entity';

const mebibyte = 1024 * 1024;
const signedUrl = 'https://bucket.example/signed?X-Amz-Signature=secret';
const projectId = '33333333-3333-4333-8333-333333333333';

type Row = { id: string; createdAt?: Date; updatedAt?: Date } & Record<string, unknown>;

function matches(row: Row, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, expected]) => {
    const actual = row[key];

    if (expected instanceof FindOperator) {
      return expected.type === 'moreThan' && actual instanceof Date && actual > expected.value;
    }

    return actual === expected;
  });
}

// Repository giả lập đủ các hàm service dùng, giữ dữ liệu trong bộ nhớ.
function createRepository<T extends Row>() {
  const rows = new Map<string, T>();
  let clock = 0;

  return {
    rows,
    create: (value: Partial<T>) => ({ ...value }) as T,
    save: async (value: T) => {
      const saved = {
        ...value,
        createdAt: value.createdAt ?? new Date(++clock),
        updatedAt: new Date(),
      };
      rows.set(value.id, saved);
      Object.assign(value, saved);
      return value;
    },
    findOneBy: async (where: Record<string, unknown>) =>
      [...rows.values()].find((row) => matches(row, where)) ?? null,
    findOne: async ({ where }: { where: Record<string, unknown> }) =>
      [...rows.values()]
        .filter((row) => matches(row, where))
        .sort((left, right) => Number(right.createdAt) - Number(left.createdAt))[0] ?? null,
  };
}

function createStorage(storedParts: StoredPart[] = [], objectSize: number | null = null) {
  return {
    createPresignedPutUrl: vi.fn(async () => ({ url: signedUrl, expiresIn: 900 })),
    createPresignedGetUrl: vi.fn(async () => ({ url: signedUrl, expiresIn: 900 })),
    createPresignedContentUrl: vi.fn(async (key: string) => `${signedUrl}&key=${key}`),
    createMultipartUpload: vi.fn(async () => 'upload-1'),
    createPresignedUploadPartUrl: vi.fn(async (_key: string, _id: string, part: number) => ({
      url: `${signedUrl}&part=${part}`,
      expiresIn: 900,
    })),
    listParts: vi.fn(async () => storedParts),
    completeMultipartUpload: vi.fn(async () => undefined),
    getObjectSize: vi.fn(async () => objectSize),
  };
}

const videoProbe: MediaProbeResult = {
  durationSeconds: 12.5,
  width: 1920,
  height: 1080,
  videoCodec: 'h264',
  hasAudio: true,
};

function setup(
  options: {
    storedParts?: StoredPart[];
    objectSize?: number | null;
    probe?: () => Promise<MediaProbeResult>;
  } = {},
) {
  const assets = createRepository<AssetEntity & Row>();
  const sessions = createRepository<AssetUploadSessionEntity & Row>();
  const storage = createStorage(options.storedParts, options.objectSize ?? null);
  const ffmpeg = { probeMedia: vi.fn(options.probe ?? (async () => videoProbe)) };
  const thumbnails = {
    createThumbnail: vi.fn(async (asset: AssetEntity) => {
      asset.thumbnailKey = `video-editor/assets/${asset.id}/thumbnail.jpg`;
    }),
  };
  const previewProxies = {
    evaluate: vi.fn(async (asset: AssetEntity) => {
      asset.proxyStatus = 'pending';
    }),
  };
  const projects = {
    assertProjectExists: vi.fn(async () => undefined),
    addAssetsToProject: vi.fn(async () => undefined),
    findAssetProjectIds: vi.fn(
      async (assetIds: string[]) => new Map(assetIds.map((assetId) => [assetId, [projectId]])),
    ),
  };
  const service = new AssetUploadsService(
    assets as unknown as Repository<AssetEntity>,
    sessions as unknown as Repository<AssetUploadSessionEntity>,
    projects as unknown as ProjectsService,
    storage as unknown as StorageService,
    ffmpeg as unknown as FfmpegService,
    thumbnails as unknown as AssetThumbnailsService,
    previewProxies as unknown as AssetPreviewProxiesService,
    { maximumUploadBytes: 20 * 1024 * mebibyte },
  );

  return { assets, sessions, storage, ffmpeg, thumbnails, previewProxies, projects, service };
}

const smallVideo = {
  filename: 'clip.mp4',
  contentType: 'video/mp4' as const,
  sizeBytes: 5 * mebibyte,
  fingerprint: 'clip.mp4:5:1',
  projectId,
};

const largeVideo = {
  filename: 'lon.mov',
  contentType: 'video/quicktime' as const,
  sizeBytes: 40 * mebibyte + 300 * mebibyte,
  fingerprint: 'lon.mov:340:1',
  projectId,
};

describe('AssetUploadsService.createSession', () => {
  let context: ReturnType<typeof setup>;

  beforeEach(() => {
    context = setup();
  });

  it('tệp nhỏ dùng một lần PUT với URL ký sẵn', async () => {
    const session = await context.service.createSession(smallVideo);

    expect(session).toMatchObject({ mode: 'single', partCount: 1, uploadUrl: signedUrl });
    expect(context.storage.createMultipartUpload).not.toHaveBeenCalled();
    expect(context.assets.rows.get(session.assetId)).toMatchObject({
      kind: 'video',
      status: 'uploading',
      storageKey: `video-editor/assets/${session.assetId}/original.mp4`,
    });
  });

  it('tệp lớn hơn 100 MiB chia nhiều phần và lưu đuôi theo định dạng', async () => {
    const session = await context.service.createSession(largeVideo);

    expect(session).toMatchObject({ mode: 'multipart', partSize: 16 * mebibyte, partCount: 22 });
    expect(context.storage.createMultipartUpload).toHaveBeenCalledWith(
      `video-editor/assets/${session.assetId}/original.mov`,
      'video/quicktime',
    );
  });

  it('chọn lại cùng tệp thì tải tiếp phiên cũ và bỏ qua phần đã xong', async () => {
    const first = await context.service.createSession(largeVideo);
    context.storage.listParts.mockResolvedValueOnce([
      { partNumber: 1, sizeBytes: 16 * mebibyte, etag: 'a' },
      { partNumber: 2, sizeBytes: 16 * mebibyte, etag: 'b' },
    ]);

    const resumed = await context.service.createSession(largeVideo);

    expect(resumed.assetId).toBe(first.assetId);
    expect(resumed.completedPartNumbers).toEqual([1, 2]);
    expect(context.storage.createMultipartUpload).toHaveBeenCalledTimes(1);
  });

  it('tệp thuộc dự án ngay khi bắt đầu tải, kể cả khi tải tiếp phiên cũ', async () => {
    const first = await context.service.createSession(largeVideo);
    await context.service.createSession({
      ...largeVideo,
      projectId: '44444444-4444-4444-8444-444444444444',
    });

    expect(context.projects.assertProjectExists).toHaveBeenCalledWith(projectId);
    expect(context.projects.addAssetsToProject.mock.calls).toEqual([
      [projectId, [first.assetId]],
      ['44444444-4444-4444-8444-444444444444', [first.assetId]],
    ]);
  });

  it('từ chối đuôi tệp không khớp định dạng và tệp vượt dung lượng tối đa', async () => {
    await expect(
      context.service.createSession({ ...smallVideo, filename: 'clip.png' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      context.service.createSession({ ...smallVideo, sizeBytes: 21 * 1024 * mebibyte }),
    ).rejects.toThrow('Tệp vượt quá dung lượng tối đa 20 GB.');
  });
});

describe('AssetUploadsService.complete', () => {
  it('multipart thiếu phần thì không hoàn tất', async () => {
    const context = setup({
      storedParts: [{ partNumber: 1, sizeBytes: 16 * mebibyte, etag: 'a' }],
    });
    const session = await context.service.createSession(largeVideo);

    await expect(context.service.complete(session.assetId)).rejects.toThrow(
      'Chưa tải lên đủ các phần',
    );
    expect(context.storage.completeMultipartUpload).not.toHaveBeenCalled();
  });

  it('đủ phần, đúng dung lượng và đọc được nội dung thì asset sẵn sàng', async () => {
    const sizeBytes = largeVideo.sizeBytes;
    const parts = Array.from({ length: 22 }, (_, index) => ({
      partNumber: index + 1,
      sizeBytes: index < 21 ? 16 * mebibyte : sizeBytes - 21 * 16 * mebibyte,
      etag: `e${index + 1}`,
    }));
    const context = setup({ storedParts: parts, objectSize: sizeBytes });
    const session = await context.service.createSession(largeVideo);

    const asset = await context.service.complete(session.assetId);

    expect(context.storage.completeMultipartUpload).toHaveBeenCalledOnce();
    expect(asset).toMatchObject({
      status: 'ready',
      durationSeconds: 12.5,
      width: 1920,
      height: 1080,
      videoCodec: 'h264',
      sizeBytes,
      contentUrl: `${signedUrl}&key=video-editor/assets/${session.assetId}/original.mov`,
      thumbnailUrl: `${signedUrl}&key=video-editor/assets/${session.assetId}/thumbnail.jpg`,
    });
    expect(context.thumbnails.createThumbnail).toHaveBeenCalledOnce();
    expect(context.previewProxies.evaluate).toHaveBeenCalledOnce();
    expect(asset).toMatchObject({
      proxyStatus: 'pending',
      previewUrl: null,
      projectIds: [projectId],
    });
    expect(context.sessions.rows.values().next().value?.status).toBe('completed');
  });

  it('dung lượng trên R2 không khớp thì báo lỗi', async () => {
    const context = setup({ objectSize: 10 });
    const session = await context.service.createSession(smallVideo);

    await expect(context.service.complete(session.assetId)).rejects.toThrow(
      'Dung lượng tệp trên kho lưu trữ không khớp',
    );
  });

  it('ffprobe lỗi thì đánh dấu failed và không lộ URL ký tạm', async () => {
    const context = setup({
      objectSize: smallVideo.sizeBytes,
      probe: async () => {
        throw new Error(`ffprobe xử lý thất bại: ${signedUrl}: Invalid data`);
      },
    });
    const session = await context.service.createSession(smallVideo);
    const error = await context.service
      .complete(session.assetId)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(BadRequestException);
    expect(String((error as Error).message)).not.toContain('X-Amz-Signature');
    expect(context.assets.rows.get(session.assetId)?.status).toBe('failed');
  });

  it('ảnh hợp lệ không cần thời lượng', async () => {
    const context = setup({
      objectSize: 2048,
      probe: async () => ({
        durationSeconds: null,
        width: 800,
        height: 600,
        videoCodec: 'png',
        hasAudio: false,
      }),
    });
    const session = await context.service.createSession({
      filename: 'banner.png',
      contentType: 'image/png',
      sizeBytes: 2048,
      fingerprint: 'banner.png:2048:1',
      projectId,
    });

    await expect(context.service.complete(session.assetId)).resolves.toMatchObject({
      kind: 'image',
      status: 'ready',
      durationSeconds: null,
      videoCodec: null,
    });
  });

  it('âm thanh cần có tiếng và thời lượng; ảnh bìa trong MP3 không tính kích thước', async () => {
    const audio = {
      filename: 'nhac-nen.mp3',
      contentType: 'audio/mpeg' as const,
      sizeBytes: 4096,
      fingerprint: 'nhac-nen.mp3:4096:1',
      projectId,
    };
    const context = setup({
      objectSize: 4096,
      probe: async () => ({
        durationSeconds: 42.5,
        width: 600,
        height: 600,
        videoCodec: 'mjpeg',
        hasAudio: true,
      }),
    });
    const session = await context.service.createSession(audio);

    await expect(context.service.complete(session.assetId)).resolves.toMatchObject({
      kind: 'audio',
      status: 'ready',
      durationSeconds: 42.5,
      width: null,
      height: null,
      videoCodec: null,
      contentUrl: `${signedUrl}&key=video-editor/assets/${session.assetId}/original.mp3`,
    });

    const silent = setup({
      objectSize: 4096,
      probe: async () => ({
        durationSeconds: 10,
        width: 600,
        height: 600,
        videoCodec: 'mjpeg',
        hasAudio: false,
      }),
    });
    const silentSession = await silent.service.createSession(audio);

    await expect(silent.service.complete(silentSession.assetId)).rejects.toThrow(
      BadRequestException,
    );
  });
});
