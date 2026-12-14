import type { ProjectTimeline } from '@ag-go-video-editor/shared';
import { describe, expect, it } from 'vitest';
import { toCapcutTimeline, type CapcutSourceAsset } from './capcut-timeline';
import { CapcutExportError, validateTimeline, type MediaClip } from './core';

const projectId = '5cbf2d54-14d9-43a0-9a7c-4739c0570243';
const video: CapcutSourceAsset = {
  id: '8a199cbc-55ae-4d41-8d14-84c67c0c7fc6',
  kind: 'video',
  filename: '20260629105134_1 The light of alhalla.mp4',
  width: 1920,
  height: 1080,
  durationSeconds: 10,
};
const image: CapcutSourceAsset = {
  id: '4e41883d-3e91-49d6-953c-f1dc4ab44df3',
  kind: 'image',
  filename: 'Ảnh đẹp.PNG',
  width: 800,
  height: 600,
  durationSeconds: null,
};
const music: CapcutSourceAsset = {
  id: '99999999-9999-4999-8999-999999999999',
  kind: 'audio',
  filename: 'Nhạc nền.mp3',
  width: null,
  height: null,
  durationSeconds: 32,
};
const assets = new Map([video, image, music].map((asset) => [asset.id, asset]));

function project(timeline: ProjectTimeline) {
  return { id: projectId, name: 'Dự án chưa đặt tên', timeline };
}

describe('toCapcutTimeline', () => {
  it('chuyển track, thời gian, vị trí, âm lượng và chữ sang timeline CapCut', () => {
    const timeline = toCapcutTimeline(
      project({
        canvas: { width: 1080, height: 1920 },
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
              },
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
                assetId: video.id,
                start: 1,
                trimStart: 0,
                trimEnd: 3,
                transform: { scale: 0.5, x: 0.25, y: -0.5 },
              },
              {
                id: 'd',
                kind: 'text',
                start: 4,
                trimStart: 0,
                trimEnd: 5,
                transform: { scale: 1, x: 0, y: 0.6 },
                text: { content: 'Xin chào', size: 12, color: '#ffcc00', bold: false },
              },
            ],
          },
        ],
      }),
      assets,
    );

    expect(timeline).toEqual({
      name: 'Du_an_chua_dat_ten-5cbf2d54',
      canvas: { width: 1080, height: 1920 },
      fps: 30,
      assets: [
        {
          id: video.id,
          type: 'video',
          file: '20260629105134_1_The_light_of_alhalla-8a199cbc.mp4',
          width: 1920,
          height: 1080,
          durationMs: 10000,
        },
        {
          id: image.id,
          type: 'image',
          file: 'Anh_dep-4e41883d.png',
          width: 800,
          height: 600,
          durationMs: undefined,
        },
      ],
      tracks: [
        {
          kind: 'media',
          clips: [
            {
              assetId: video.id,
              startMs: 0,
              durationMs: 6000,
              sourceStartMs: 2000,
              volume: 1,
              layout: { scale: 1, x: 0, y: 0 },
            },
            {
              assetId: image.id,
              startMs: 6000,
              durationMs: 5000,
              layout: { scale: 1, x: 0, y: 0 },
            },
          ],
        },
        {
          kind: 'media',
          clips: [
            {
              assetId: video.id,
              startMs: 1000,
              durationMs: 3000,
              sourceStartMs: 0,
              volume: 0,
              layout: { scale: 0.5, x: 0.25, y: -0.5 },
            },
          ],
        },
        {
          kind: 'text',
          clips: [
            {
              text: 'Xin chào',
              startMs: 4000,
              durationMs: 5000,
              size: 12,
              color: '#FFCC00',
              bold: false,
              layout: { x: 0, y: 0.6 },
            },
          ],
        },
      ],
    });
    expect(() => validateTimeline(timeline)).not.toThrow();
  });

  it('xuất track nhạc kèm âm lượng, fade; tiếng video cũng mang âm lượng/fade; track tắt tiếng về 0', () => {
    const timeline = toCapcutTimeline(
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
            muted: false,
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
          {
            id: 'sfx',
            kind: 'audio',
            muted: true,
            clips: [
              {
                id: 's',
                kind: 'audio',
                assetId: music.id,
                start: 0,
                trimStart: 0,
                trimEnd: 4,
                fadeOut: 9,
              },
            ],
          },
        ],
      }),
      assets,
    );

    expect(timeline.assets).toContainEqual({
      id: music.id,
      type: 'audio',
      file: 'Nhac_nen-99999999.mp3',
      durationMs: 32000,
    });
    expect(timeline.tracks.map((track) => track.kind)).toEqual(['media', 'audio', 'audio']);
    expect(timeline.tracks[0]?.clips[0]).toMatchObject({ volume: 0.3, fadeInMs: 1000 });
    expect(timeline.tracks[0]?.clips[0]).not.toHaveProperty('fadeOutMs');
    expect(timeline.tracks[1]?.clips).toEqual([
      {
        assetId: music.id,
        startMs: 1000,
        durationMs: 20000,
        sourceStartMs: 4000,
        volume: 0.5,
        fadeInMs: 2000,
        fadeOutMs: 3000,
      },
    ]);
    // Fade out 9 giây trên clip 4 giây kẹp còn nửa clip; track tắt tiếng thì âm lượng 0.
    expect(timeline.tracks[2]?.clips[0]).toMatchObject({ volume: 0, fadeOutMs: 2000 });
    expect(() => validateTimeline(timeline)).not.toThrow();
  });

  it('xoay, độ trong suốt, lật và màu nền chỉ ghi khi khác mặc định', () => {
    const timeline = toCapcutTimeline(
      project({
        background: '#FFCC00',
        tracks: [
          {
            id: 'main',
            muted: false,
            clips: [
              {
                id: 'styled',
                kind: 'image',
                assetId: image.id,
                start: 0,
                trimStart: 0,
                trimEnd: 2,
                transform: { scale: 0.5, x: 0, y: 0, rotation: -45, opacity: 1.4, flipY: true },
              },
              {
                id: 'faded',
                kind: 'image',
                assetId: image.id,
                start: 2,
                trimStart: 0,
                trimEnd: 2,
                transform: { scale: 1, x: 0, y: 0, opacity: 0.25, flipX: true },
              },
              { id: 'plain', kind: 'image', assetId: image.id, start: 4, trimStart: 0, trimEnd: 2 },
            ],
          },
        ],
      }),
      assets,
    );
    const layouts = timeline.tracks[0]?.clips.map((clip) => (clip as MediaClip).layout);

    expect(timeline.background).toBe('#FFCC00');
    expect(layouts).toEqual([
      { scale: 0.5, x: 0, y: 0, rotation: -45, flipVertical: true },
      { scale: 1, x: 0, y: 0, alpha: 0.25, flipHorizontal: true },
      { scale: 1, x: 0, y: 0 },
    ]);
    expect(() => validateTimeline(timeline)).not.toThrow();
    expect(() => validateTimeline({ ...timeline, background: 'yellow' })).toThrow(/#RRGGBB/);
  });

  it('tốc độ: durationMs là độ dài trên timeline, đoạn nguồn = durationMs × speed; 1× không ghi speed', () => {
    const timeline = toCapcutTimeline(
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
              { id: 'b', kind: 'video', assetId: video.id, start: 3, trimStart: 0, trimEnd: 1 },
            ],
          },
          {
            id: 'music',
            kind: 'audio',
            muted: false,
            clips: [
              {
                id: 'm',
                kind: 'audio',
                assetId: music.id,
                start: 0,
                trimStart: 30,
                trimEnd: 32,
                speed: 0.5,
              },
            ],
          },
        ],
      }),
      assets,
    );

    expect(timeline.tracks[0]?.clips).toMatchObject([
      { startMs: 0, durationMs: 3000, sourceStartMs: 2000, speed: 2 },
      { startMs: 3000, durationMs: 1000, sourceStartMs: 0 },
    ]);
    expect(timeline.tracks[0]?.clips[1]).not.toHaveProperty('speed');
    expect(timeline.tracks[1]?.clips[0]).toMatchObject({
      durationMs: 4000,
      sourceStartMs: 30000,
      speed: 0.5,
    });
    expect(() => validateTimeline(timeline)).not.toThrow();
    // Đoạn nguồn 2 giây × 0,5 vượt quá tệp 32 giây nếu bắt đầu ở 31 giây.
    const overrun = structuredClone(timeline);
    (overrun.tracks[1]!.clips[0] as MediaClip).sourceStartMs = 31000;
    expect(() => validateTimeline(overrun)).toThrow(/vượt quá/);
    (overrun.tracks[1]!.clips[0] as MediaClip).speed = 20;
    expect(() => validateTimeline(overrun)).toThrow(/speed/);
  });

  it('mặc định khung 1920x1080 và bỏ chữ rỗng', () => {
    const timeline = toCapcutTimeline(
      project({
        tracks: [
          {
            id: 'main',
            muted: false,
            clips: [
              { id: 'a', kind: 'image', assetId: image.id, start: 0, trimStart: 0, trimEnd: 5 },
            ],
          },
          {
            id: 'texts',
            muted: false,
            clips: [
              {
                id: 't',
                kind: 'text',
                start: 0,
                trimStart: 0,
                trimEnd: 5,
                text: { content: '  ', size: 10, color: '#FFFFFF', bold: true },
              },
            ],
          },
        ],
      }),
      assets,
    );

    expect(timeline.canvas).toEqual({ width: 1920, height: 1080 });
    expect(timeline.tracks).toHaveLength(1);
  });

  it('cắt đoạn vượt độ dài video và sửa chồng 1ms do làm tròn', () => {
    const shortVideo = { ...video, durationSeconds: 7.9996 };
    const timeline = toCapcutTimeline(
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
                start: 0.0004,
                trimStart: 0,
                trimEnd: 1.0002,
              },
              {
                id: 'b',
                kind: 'video',
                assetId: video.id,
                start: 1.0004,
                trimStart: 6,
                trimEnd: 8,
              },
            ],
          },
        ],
      }),
      new Map([[video.id, shortVideo]]),
    );

    expect(timeline.tracks[0]?.clips).toMatchObject([
      { startMs: 0, durationMs: 1001, sourceStartMs: 0 },
      { startMs: 1001, durationMs: 1998, sourceStartMs: 6001 },
    ]);
    expect(() => validateTimeline(timeline)).not.toThrow();
  });

  it('báo lỗi khi tệp đã bị xóa hoặc dự án trống', () => {
    const missing = project({
      tracks: [
        {
          id: 'main',
          muted: false,
          clips: [{ id: 'a', kind: 'video', assetId: 'gone', start: 0, trimStart: 0, trimEnd: 1 }],
        },
      ],
    });

    expect(() => toCapcutTimeline(missing, assets)).toThrow(CapcutExportError);
    expect(() => toCapcutTimeline(missing, assets)).toThrow(/đã bị xóa/);
    expect(() =>
      toCapcutTimeline(project({ tracks: [{ id: 'main', muted: false, clips: [] }] }), assets),
    ).toThrow(/chưa có clip/);
  });
});

describe('toCapcutTimeline với chuyển cảnh và kiểu chữ', () => {
  const timeline = toCapcutTimeline(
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
              trimEnd: 4,
              transition: { type: 'wipe', duration: 0.8 },
            },
            {
              id: 'b',
              kind: 'image',
              assetId: image.id,
              start: 4,
              trimStart: 0,
              trimEnd: 1,
              transition: { type: 'zoom', duration: 3 },
            },
            {
              id: 'c',
              kind: 'video',
              assetId: video.id,
              start: 5,
              trimStart: 4,
              trimEnd: 8,
              transition: { type: 'dissolve', duration: 1 },
            },
          ],
        },
        {
          id: 'overlay',
          muted: false,
          clips: [
            {
              id: 't',
              kind: 'text',
              start: 0,
              trimStart: 0,
              trimEnd: 3,
              text: {
                content: 'xin chào việt nam',
                size: 12,
                color: '#ffdc00',
                bold: false,
                font: 'montserrat',
                italic: true,
                underline: true,
                align: 'left',
                textCase: 'upper',
                lineHeight: 1.5,
                strokeColor: '#000000',
                strokeWidth: 0.12,
                backgroundColor: '#7c3aed',
                shadow: true,
              },
            },
            {
              id: 'u',
              kind: 'text',
              start: 3,
              trimStart: 0,
              trimEnd: 2,
              text: { content: 'Chữ thường', size: 10, color: '#FFFFFF', bold: true, font: 'lora' },
            },
          ],
        },
      ],
    }),
    assets,
  );
  const [mainTrack, textTrack] = timeline.tracks;
  const mainClips = (mainTrack?.clips ?? []) as MediaClip[];

  it('gắn hiệu ứng thư viện CapCut vào clip trái, kẹp theo nửa clip ngắn hơn, clip cuối không có', () => {
    expect(mainClips[0]?.transition).toEqual({
      name: 'Right Wipe',
      effectId: '7622987687233948935',
      categoryId: '123456',
      categoryName: 'heycan_search_transition',
      isOverlap: true,
      durationMs: 500,
    });
    expect(mainClips[1]?.transition).toMatchObject({ name: 'Pull in', durationMs: 500 });
    expect(mainClips[2]?.transition).toBeUndefined();
    expect(() => validateTimeline(timeline)).not.toThrow();
  });

  it('chữ hoa áp vào nội dung, đổi kiểu chữ và font sang trường của CapCut', () => {
    expect(textTrack?.clips[0]).toMatchObject({
      text: 'XIN CHÀO VIỆT NAM',
      color: '#FFDC00',
      italic: true,
      underline: true,
      align: 'left',
      lineSpacing: 0.32,
      stroke: { color: '#000000', width: 0.12 },
      backgroundColor: '#7C3AED',
      shadow: true,
      font: { resourceId: '7540633113777540353', title: 'Montserrat' },
    });
    expect(textTrack?.clips[1]).toEqual({
      text: 'Chữ thường',
      startMs: 3000,
      durationMs: 2000,
      size: 10,
      color: '#FFFFFF',
      bold: true,
      layout: { x: 0, y: 0 },
    });
  });
});
