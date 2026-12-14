import type { AssetResponse } from '@ag-go-video-editor/shared';
import { describe, expect, it } from 'vitest';
import { createLibraryMediaItem, getMediaContentType, getMediaKind } from './local-media';

const videoAsset: AssetResponse = {
  id: 'asset-1',
  kind: 'video',
  filename: 'clip.mp4',
  contentType: 'video/mp4',
  sizeBytes: 1024,
  status: 'ready',
  durationSeconds: 20,
  width: 1920,
  height: 1080,
  videoCodec: 'h264',
  contentUrl: 'https://bucket.example/original.mp4?signed',
  thumbnailUrl: 'https://bucket.example/thumbnail.jpg?signed',
  previewUrl: null,
  proxyStatus: 'not_needed',
  projectIds: ['project-1'],
  createdAt: '2026-12-09T00:00:00.000Z',
};

describe('createLibraryMediaItem', () => {
  it('video có sẵn thumbnail và thời lượng từ máy chủ thì sẵn sàng ngay', () => {
    expect(createLibraryMediaItem(videoAsset)).toMatchObject({
      status: 'ready',
      duration: 20,
      thumbnailUrl: videoAsset.thumbnailUrl,
      objectUrl: videoAsset.contentUrl,
    });
  });

  it('video nặng đã có proxy thì phát bằng proxy, vẫn giữ thời lượng của file gốc', () => {
    expect(
      createLibraryMediaItem({
        ...videoAsset,
        previewUrl: 'https://bucket.example/proxy.mp4?signed',
        proxyStatus: 'ready',
      }),
    ).toMatchObject({
      objectUrl: 'https://bucket.example/proxy.mp4?signed',
      proxyStatus: 'ready',
      duration: 20,
    });
  });

  it('proxy đang tạo thì tạm phát file gốc', () => {
    expect(createLibraryMediaItem({ ...videoAsset, proxyStatus: 'pending' })).toMatchObject({
      objectUrl: videoAsset.contentUrl,
      proxyStatus: 'pending',
    });
  });

  it('video thiếu thumbnail thì để trình duyệt tự tạo như trước', () => {
    expect(createLibraryMediaItem({ ...videoAsset, thumbnailUrl: null })).toMatchObject({
      status: 'processing',
      thumbnailUrl: null,
    });
  });

  it('ảnh dùng chính tệp ảnh làm thumbnail', () => {
    const imageAsset: AssetResponse = {
      ...videoAsset,
      kind: 'image',
      contentType: 'image/png',
      durationSeconds: null,
      thumbnailUrl: null,
      contentUrl: 'https://bucket.example/original.png?signed',
    };

    expect(createLibraryMediaItem(imageAsset)).toMatchObject({
      status: 'ready',
      thumbnailUrl: imageAsset.contentUrl,
    });
  });

  it('tệp tải dở không có thumbnail', () => {
    expect(
      createLibraryMediaItem({ ...videoAsset, status: 'uploading', contentUrl: null }),
    ).toMatchObject({ status: 'error', thumbnailUrl: null, upload: { status: 'interrupted' } });
  });
});

describe('nhận tệp âm thanh', () => {
  const file = (name: string, type: string) => new File(['x'], name, { type });

  it('nhận MP3/WAV/M4A/AAC kể cả khi trình duyệt báo tên kiểu khác', () => {
    expect(getMediaContentType(file('nhac.mp3', 'audio/mpeg'))).toBe('audio/mpeg');
    expect(getMediaContentType(file('nhac.wav', 'audio/x-wav'))).toBe('audio/wav');
    expect(getMediaContentType(file('nhac.m4a', 'audio/x-m4a'))).toBe('audio/mp4');
    expect(getMediaContentType(file('nhac.aac', ''))).toBe('audio/aac');
    expect(getMediaContentType(file('nhac.mp3', 'video/mp4'))).toBeNull();
    expect(getMediaKind('audio/wav')).toBe('audio');
    expect(getMediaKind('image/png')).toBe('image');
    expect(getMediaKind('video/quicktime')).toBe('video');
  });

  it('tệp âm thanh từ máy chủ không có ảnh xem trước và sẵn sàng ngay', () => {
    const item = createLibraryMediaItem({
      id: 'a1',
      kind: 'audio',
      filename: 'nhac.mp3',
      contentType: 'audio/mpeg',
      sizeBytes: 100,
      status: 'ready',
      durationSeconds: 42,
      width: null,
      height: null,
      videoCodec: null,
      contentUrl: 'https://example.invalid/nhac.mp3',
      thumbnailUrl: null,
      previewUrl: null,
      proxyStatus: null,
      projectIds: ['project-1'],
      createdAt: '2026-12-10T00:00:00.000Z',
    });

    expect(item).toMatchObject({
      kind: 'audio',
      thumbnailUrl: null,
      status: 'ready',
      duration: 42,
    });
  });
});
