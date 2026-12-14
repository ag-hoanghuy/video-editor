import type { ProjectTimeline } from '@ag-go-video-editor/shared';
import { describe, expect, it } from 'vitest';
import {
  PremiereExportError,
  toPremiereSequence,
  type PremiereSourceAsset,
} from './premiere-sequence';

const projectId = '5cbf2d54-14d9-43a0-9a7c-4739c0570243';
const video: PremiereSourceAsset = {
  id: '8a199cbc-55ae-4d41-8d14-84c67c0c7fc6',
  kind: 'video',
  filename: 'Phim chính.mp4',
  width: 1920,
  height: 1080,
  durationSeconds: 10,
};
const vertical: PremiereSourceAsset = {
  id: '4e41883d-3e91-49d6-953c-f1dc4ab44df3',
  kind: 'video',
  filename: 'doc.mp4',
  width: 2160,
  height: 3840,
  durationSeconds: 20,
};
const image: PremiereSourceAsset = {
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'image',
  filename: 'anh.png',
  width: 800,
  height: 600,
  durationSeconds: null,
};
const music: PremiereSourceAsset = {
  id: '99999999-9999-4999-8999-999999999999',
  kind: 'audio',
  filename: 'Nhạc nền.mp3',
  width: null,
  height: null,
  durationSeconds: 32,
};
const assets = new Map([video, vertical, image, music].map((asset) => [asset.id, asset]));
const fullVolume = { volume: 1, fadeInFrames: 0, fadeOutFrames: 0 };
const stereo = { channels: 2, sampleRate: 48000 };

function project(timeline: ProjectTimeline) {
  return { id: projectId, name: 'Phim giới thiệu', timeline };
}

describe('toPremiereSequence', () => {
  it('chuyển track, khung hình, vị trí, chữ và thông tin tiếng', () => {
    const sequence = toPremiereSequence(
      project({
        tracks: [
          {
            id: 'main',
            muted: false,
            clips: [
              { id: 'a', kind: 'video', assetId: video.id, start: 0, trimStart: 2, trimEnd: 8 },
              { id: 'b', kind: 'image', assetId: image.id, start: 6, trimStart: 0, trimEnd: 5 },
            ],
          },
          {
            id: 'overlay',
            muted: true,
            clips: [
              {
                id: 'c',
                kind: 'video',
                assetId: vertical.id,
                start: 1,
                trimStart: 0,
                trimEnd: 4,
                transform: { scale: 0.4, x: 0.5, y: 0.5 },
              },
              {
                id: 'd',
                kind: 'text',
                start: 5,
                trimStart: 0,
                trimEnd: 2,
                text: { content: 'Xin chào', size: 10, color: '#FFCC00', bold: true },
              },
            ],
          },
          { id: 'empty', muted: false, clips: [] },
        ],
      }),
      assets,
      new Map([
        [video.id, stereo],
        [vertical.id, null],
      ]),
    );

    expect(sequence.name).toBe('Phim giới thiệu');
    expect(sequence.packageName).toBe('Phim_gioi_thieu-5cbf2d54');
    expect(sequence.canvas).toEqual({ width: 1920, height: 1080 });
    expect(sequence.media).toEqual([
      {
        assetId: video.id,
        file: 'Phim_chinh-8a199cbc.mp4',
        kind: 'video',
        width: 1920,
        height: 1080,
        durationFrames: 300,
        audio: stereo,
      },
      {
        assetId: image.id,
        file: 'anh-11111111.png',
        kind: 'image',
        width: 800,
        height: 600,
        durationFrames: 324000,
        audio: null,
      },
      {
        assetId: vertical.id,
        file: 'doc-4e41883d.mp4',
        kind: 'video',
        width: 2160,
        height: 3840,
        durationFrames: 600,
        audio: null,
      },
    ]);
    expect(sequence.tracks).toEqual([
      {
        kind: 'video',
        muted: false,
        items: [
          {
            type: 'media',
            assetId: video.id,
            startFrame: 0,
            endFrame: 180,
            inFrame: 60,
            transform: { scale: 1, x: 0, y: 0 },
            audio: fullVolume,
          },
          {
            type: 'media',
            assetId: image.id,
            startFrame: 180,
            endFrame: 330,
            inFrame: 0,
            transform: { scale: 1, x: 0, y: 0 },
            audio: fullVolume,
          },
        ],
      },
      {
        kind: 'video',
        muted: true,
        items: [
          {
            type: 'media',
            assetId: vertical.id,
            startFrame: 30,
            endFrame: 150,
            inFrame: 0,
            transform: { scale: 0.4, x: 0.5, y: 0.5 },
            audio: fullVolume,
          },
          {
            type: 'text',
            startFrame: 150,
            endFrame: 210,
            text: { content: 'Xin chào', size: 10, color: '#FFCC00', bold: true },
            transform: { scale: 1, x: 0, y: 0 },
          },
        ],
      },
    ]);
  });

  it('track nhạc thành track Audio: tệp chỉ có tiếng, âm lượng và fade theo khung hình', () => {
    const sequence = toPremiereSequence(
      project({
        tracks: [
          {
            id: 'main',
            muted: false,
            clips: [
              {
                id: 'a',
                kind: 'video',
                assetId: video.id,
                start: 0,
                trimStart: 0,
                trimEnd: 6,
                volume: 0.3,
                fadeIn: 1,
              },
            ],
          },
          {
            id: 'music',
            kind: 'audio',
            muted: true,
            clips: [
              {
                id: 'm',
                kind: 'audio',
                assetId: music.id,
                start: 1,
                trimStart: 4,
                trimEnd: 24,
                volume: 0.5,
                fadeIn: 2,
                fadeOut: 3,
              },
            ],
          },
        ],
      }),
      assets,
      new Map([
        [video.id, stereo],
        [music.id, { channels: 1, sampleRate: 44100 }],
      ]),
    );

    expect(sequence.media).toContainEqual({
      assetId: music.id,
      file: 'Nhac_nen-99999999.mp3',
      kind: 'audio',
      width: 0,
      height: 0,
      durationFrames: 960,
      audio: { channels: 1, sampleRate: 44100 },
    });
    expect(sequence.tracks.map((track) => [track.kind, track.muted])).toEqual([
      ['video', false],
      ['audio', true],
    ]);
    expect(sequence.tracks[0]?.items[0]).toMatchObject({
      audio: { volume: 0.3, fadeInFrames: 30, fadeOutFrames: 0 },
    });
    expect(sequence.tracks[1]?.items[0]).toMatchObject({
      type: 'media',
      assetId: music.id,
      startFrame: 30,
      endFrame: 630,
      inFrame: 120,
      audio: { volume: 0.5, fadeInFrames: 60, fadeOutFrames: 90 },
    });
  });

  it('ffprobe không đọc được tệp nhạc thì vẫn khai báo stereo 48 kHz', () => {
    const sequence = toPremiereSequence(
      project({
        tracks: [
          { id: 'main', muted: false, clips: [] },
          {
            id: 'music',
            kind: 'audio',
            muted: false,
            clips: [
              { id: 'm', kind: 'audio', assetId: music.id, start: 0, trimStart: 0, trimEnd: 5 },
            ],
          },
        ],
      }),
      assets,
      new Map(),
    );

    expect(sequence.media[0]?.audio).toEqual({ channels: 2, sampleRate: 48000 });
  });

  it('cắt đoạn vượt độ dài video và dời clip chồng 1 khung do làm tròn', () => {
    const sequence = toPremiereSequence(
      project({
        canvas: { width: 1080, height: 1920 },
        tracks: [
          {
            id: 'main',
            muted: false,
            clips: [
              { id: 'a', kind: 'video', assetId: video.id, start: 0, trimStart: 0, trimEnd: 1.02 },
              { id: 'b', kind: 'video', assetId: video.id, start: 1.01, trimStart: 8, trimEnd: 12 },
            ],
          },
        ],
      }),
      assets,
      new Map(),
    );

    expect(sequence.canvas).toEqual({ width: 1080, height: 1920 });
    expect(sequence.tracks[0]?.items).toMatchObject([
      { startFrame: 0, endFrame: 31, inFrame: 0 },
      { startFrame: 31, endFrame: 90, inFrame: 241 },
    ]);
  });

  it('giữ màu nền và các trường xoay, lật, độ trong suốt của clip', () => {
    const transform = { scale: 1, x: 0, y: 0, rotation: 30, flipX: true, opacity: 0.4 };
    const clip = {
      id: 'a',
      kind: 'image' as const,
      assetId: image.id,
      start: 0,
      trimStart: 0,
      trimEnd: 1,
    };
    const styled = toPremiereSequence(
      project({
        background: '#FFCC00',
        tracks: [{ id: 'main', muted: false, clips: [{ ...clip, transform }] }],
      }),
      assets,
      new Map(),
    );
    const plain = toPremiereSequence(
      project({ tracks: [{ id: 'main', muted: false, clips: [clip] }] }),
      assets,
      new Map(),
    );

    expect(styled.background).toBe('#FFCC00');
    expect(styled.tracks[0]?.items[0]?.transform).toEqual(transform);
    expect(plain).not.toHaveProperty('background');
  });

  it('tốc độ: độ dài trên timeline = nguồn chia tốc độ, khung vào theo nguồn; không vượt quá độ dài tệp', () => {
    const sequence = toPremiereSequence(
      project({
        tracks: [
          {
            id: 'main',
            muted: false,
            clips: [
              {
                id: 'a',
                kind: 'video',
                assetId: video.id,
                start: 0,
                trimStart: 2,
                trimEnd: 8,
                speed: 2,
              },
              {
                id: 'b',
                kind: 'video',
                assetId: video.id,
                start: 3,
                trimStart: 9,
                trimEnd: 10,
                speed: 0.5,
              },
            ],
          },
        ],
      }),
      assets,
      new Map(),
    );

    expect(sequence.tracks[0]?.items).toMatchObject([
      { startFrame: 0, endFrame: 90, inFrame: 60, speed: 2 },
      { startFrame: 90, endFrame: 150, inFrame: 270, speed: 0.5 },
    ]);
    expect(sequence.tracks[0]?.items[0]).not.toHaveProperty('speed', 1);
  });

  it('báo lỗi tiếng Việt khi tệp đã bị xóa hoặc dự án trống', () => {
    const missing = project({
      tracks: [
        {
          id: 'main',
          muted: false,
          clips: [{ id: 'a', kind: 'video', assetId: 'gone', start: 0, trimStart: 0, trimEnd: 1 }],
        },
      ],
    });

    expect(() => toPremiereSequence(missing, assets, new Map())).toThrow(PremiereExportError);
    expect(() => toPremiereSequence(missing, assets, new Map())).toThrow(/đã bị xóa/);
    expect(() =>
      toPremiereSequence(
        project({ tracks: [{ id: 'main', muted: false, clips: [] }] }),
        assets,
        new Map(),
      ),
    ).toThrow(/chưa có clip/);
  });
});

describe('toPremiereSequence với chuyển cảnh', () => {
  const sequence = toPremiereSequence(
    project({
      tracks: [
        {
          id: 'main',
          muted: false,
          clips: [
            {
              id: 'a',
              kind: 'video',
              assetId: video.id,
              start: 0,
              trimStart: 1,
              trimEnd: 5,
              transition: { type: 'dissolve', duration: 1 },
            },
            {
              id: 'b',
              kind: 'video',
              assetId: video.id,
              start: 4,
              trimStart: 0.2,
              trimEnd: 3.2,
              transition: { type: 'wipe', duration: 1 },
            },
            {
              id: 'c',
              kind: 'image',
              assetId: image.id,
              start: 7,
              trimStart: 0,
              trimEnd: 0.5,
              transition: { type: 'zoom', duration: 1 },
            },
            { id: 'd', kind: 'video', assetId: video.id, start: 7.5, trimStart: 9, trimEnd: 10 },
          ],
        },
      ],
    }),
    assets,
    new Map(),
  );
  const items = sequence.tracks[0]?.items ?? [];
  const transitionOf = (index: number) => {
    const item = items[index];
    return item?.type === 'media' ? item.transitionOut : undefined;
  };

  it('nửa chuyển cảnh theo khung hình, kẹp theo phần nguồn còn có ở hai đầu', () => {
    // b chỉ còn 0,2 giây (6 khung) nguồn phía trước nên chuyển cảnh a→b ngắn lại còn 2 × 6 khung.
    expect(transitionOf(0)).toEqual({ type: 'dissolve', halfFrames: 6 });
    // c là ảnh dài 0,5 giây: kẹp nửa clip ngắn hơn = 0,25 giây → 4 khung mỗi bên.
    expect(transitionOf(1)).toEqual({ type: 'wipe', halfFrames: 4 });
    expect(transitionOf(2)).toEqual({ type: 'zoom', halfFrames: 4 });
    expect(transitionOf(3)).toBeUndefined();
  });
});
