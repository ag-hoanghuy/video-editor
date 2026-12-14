import type { ProjectTimeline } from '@ag-go-video-editor/shared';
import { describe, expect, it } from 'vitest';
import {
  RenderPlanError,
  scaleRenderCanvas,
  toRenderPlan,
  type RenderSourceAsset,
} from './render-plan';

const assets = new Map<string, RenderSourceAsset>([
  ['video', { id: 'video', kind: 'video' }],
  ['image', { id: 'image', kind: 'image' }],
  ['music', { id: 'music', kind: 'audio' }],
]);

describe('toRenderPlan', () => {
  it('giữ thứ tự track, sắp clip theo thời gian và tính tổng thời lượng tới clip kết thúc muộn nhất', () => {
    const timeline: ProjectTimeline = {
      tracks: [
        {
          id: 'main',
          muted: false,
          clips: [
            { id: 'b', kind: 'image', assetId: 'image', start: 3, trimStart: 0, trimEnd: 2 },
            { id: 'a', kind: 'video', assetId: 'video', start: 0, trimStart: 1.5, trimEnd: 4.5 },
          ],
        },
        {
          id: 'overlay',
          muted: true,
          clips: [
            {
              id: 'c',
              kind: 'text',
              start: 4,
              trimStart: 0,
              trimEnd: 3,
              text: { content: 'Chào', size: 10, color: '#FFFFFF', bold: false },
            },
          ],
        },
      ],
    };

    const plan = toRenderPlan(timeline, assets, 1080);

    expect(plan.canvas).toEqual({ width: 1920, height: 1080 });
    expect(plan.fps).toBe(30);
    expect(plan.durationSeconds).toBe(7);
    expect(plan.assetIds).toEqual(['video', 'image']);
    expect(plan.tracks[0]?.layers).toEqual([
      {
        type: 'media',
        assetId: 'video',
        kind: 'video',
        start: 0,
        duration: 3,
        sourceStart: 1.5,
        speed: 1,
        transform: { scale: 1, x: 0, y: 0 },
        audio: { volume: 1, fadeIn: 0, fadeOut: 0 },
      },
      {
        type: 'media',
        assetId: 'image',
        kind: 'image',
        start: 3,
        duration: 2,
        sourceStart: 0,
        speed: 1,
        transform: { scale: 1, x: 0, y: 0 },
        audio: { volume: 1, fadeIn: 0, fadeOut: 0 },
      },
    ]);
    expect(plan.tracks[1]).toMatchObject({ muted: true, layers: [{ type: 'text', start: 4 }] });
  });

  it('bỏ chữ rỗng, clip quá ngắn và track trống; dùng khung của dự án', () => {
    const plan = toRenderPlan(
      {
        canvas: { width: 1080, height: 1920 },
        tracks: [
          {
            id: 'main',
            muted: false,
            clips: [
              { id: 'a', kind: 'video', assetId: 'video', start: 0, trimStart: 0, trimEnd: 2 },
              { id: 'b', kind: 'video', assetId: 'video', start: 2, trimStart: 0, trimEnd: 0.01 },
            ],
          },
          {
            id: 'text',
            muted: false,
            clips: [
              {
                id: 'c',
                kind: 'text',
                start: 0,
                trimStart: 0,
                trimEnd: 5,
                text: { content: '   ', size: 10, color: '#FFFFFF', bold: false },
              },
            ],
          },
        ],
      },
      assets,
      1080,
    );

    expect(plan.canvas).toEqual({ width: 1080, height: 1920 });
    expect(plan.durationSeconds).toBe(2);
    expect(plan.tracks).toHaveLength(1);
    expect(plan.tracks[0]?.layers).toHaveLength(1);
  });

  it('báo lỗi tiếng Việt khi clip trỏ tới tệp đã xóa hoặc dự án trống', () => {
    const missing: ProjectTimeline = {
      tracks: [
        {
          id: 'main',
          muted: false,
          clips: [{ id: 'a', kind: 'video', assetId: 'gone', start: 0, trimStart: 0, trimEnd: 2 }],
        },
      ],
    };

    expect(() => toRenderPlan(missing, assets, 1080)).toThrow(RenderPlanError);
    expect(() => toRenderPlan(missing, assets, 1080)).toThrow(/đã bị xóa/);
    expect(() => toRenderPlan({ tracks: [] }, assets, 1080)).toThrow(/chưa có clip/);
  });

  it('clip âm thanh thành lớp tiếng; âm lượng kẹp 0..1, fade không quá nửa độ dài clip', () => {
    const plan = toRenderPlan(
      {
        tracks: [
          {
            id: 'main',
            muted: false,
            clips: [
              {
                id: 'a',
                kind: 'video',
                assetId: 'video',
                start: 0,
                trimStart: 0,
                trimEnd: 4,
                volume: 0.3,
                fadeOut: 9,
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
                assetId: 'music',
                start: 2,
                trimStart: 5,
                trimEnd: 15,
                volume: 0.8,
                fadeIn: 1.5,
              },
            ],
          },
        ],
      },
      assets,
      1080,
    );

    expect(plan.durationSeconds).toBe(12);
    expect(plan.assetIds).toEqual(['video', 'music']);
    expect(plan.tracks[0]?.layers[0]).toMatchObject({
      type: 'media',
      audio: { volume: 0.3, fadeIn: 0, fadeOut: 2 },
    });
    expect(plan.tracks[1]?.layers).toEqual([
      {
        type: 'audio',
        assetId: 'music',
        start: 2,
        duration: 10,
        sourceStart: 5,
        speed: 1,
        audio: { volume: 0.8, fadeIn: 1.5, fadeOut: 0 },
      },
    ]);
  });

  it('tốc độ: độ dài trên timeline = đoạn nguồn chia tốc độ; ảnh không đổi tốc độ', () => {
    const plan = toRenderPlan(
      {
        tracks: [
          {
            id: 'main',
            muted: false,
            clips: [
              {
                id: 'a',
                kind: 'video',
                assetId: 'video',
                start: 0,
                trimStart: 2,
                trimEnd: 8,
                speed: 2,
              },
              { id: 'b', kind: 'image', assetId: 'image', start: 3, trimStart: 0, trimEnd: 2 },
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
                assetId: 'music',
                start: 0,
                trimStart: 0,
                trimEnd: 4,
                speed: 0.5,
                fadeOut: 9,
              },
            ],
          },
        ],
      },
      assets,
      1080,
    );

    expect(plan.tracks[0]?.layers).toMatchObject([
      { kind: 'video', start: 0, duration: 3, sourceStart: 2, speed: 2 },
      { kind: 'image', start: 3, duration: 2, speed: 1 },
    ]);
    // 4 giây nguồn chạy 0,5× dài 8 giây; fade out kẹp còn nửa độ dài trên timeline.
    expect(plan.tracks[1]?.layers[0]).toMatchObject({
      type: 'audio',
      duration: 8,
      speed: 0.5,
      audio: { fadeOut: 4 },
    });
    expect(plan.durationSeconds).toBe(8);
  });

  it('720p thu cạnh ngắn về 720 (số chẵn), không phóng to khung nhỏ', () => {
    expect(scaleRenderCanvas({ width: 1920, height: 1080 }, 720)).toEqual({
      width: 1280,
      height: 720,
    });
    expect(scaleRenderCanvas({ width: 1080, height: 1920 }, 720)).toEqual({
      width: 720,
      height: 1280,
    });
    expect(scaleRenderCanvas({ width: 1080, height: 1350 }, 720)).toEqual({
      width: 720,
      height: 900,
    });
    expect(scaleRenderCanvas({ width: 3840, height: 2160 }, 1080)).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(scaleRenderCanvas({ width: 1000, height: 562 }, 720)).toEqual({
      width: 1000,
      height: 562,
    });
    expect(scaleRenderCanvas({ width: 1001, height: 1500 }, 720)).toEqual({
      width: 720,
      height: 1078,
    });
  });
});

describe('chuyển cảnh trong render plan', () => {
  const sourceAssets = new Map<string, RenderSourceAsset>([
    ['video', { id: 'video', kind: 'video', durationSeconds: 10 }],
    ['image', { id: 'image', kind: 'image', durationSeconds: null }],
  ]);
  const plan = toRenderPlan(
    {
      tracks: [
        {
          id: 'main',
          muted: false,
          clips: [
            {
              id: 'a',
              kind: 'video',
              assetId: 'video',
              start: 0,
              trimStart: 0.2,
              trimEnd: 4.2,
              transition: { type: 'dissolve', duration: 1 },
            },
            {
              id: 'b',
              kind: 'video',
              assetId: 'video',
              start: 4,
              trimStart: 8,
              trimEnd: 10,
              transition: { type: 'fade-black', duration: 5 },
            },
            {
              id: 'c',
              kind: 'image',
              assetId: 'image',
              start: 6,
              trimStart: 0,
              trimEnd: 3,
              transition: { type: 'zoom', duration: 1 },
            },
          ],
        },
        {
          id: 'overlay',
          muted: false,
          clips: [
            {
              id: 'd',
              kind: 'video',
              assetId: 'video',
              start: 0,
              trimStart: 0,
              trimEnd: 2,
              transition: { type: 'wipe', duration: 1 },
            },
          ],
        },
      ],
    },
    sourceAssets,
    1080,
  );
  const [first, second, third] = plan.tracks[0]?.layers ?? [];

  it('chồng hình: clip trước chạy thêm nửa chuyển cảnh, clip sau bắt đầu sớm nửa chuyển cảnh', () => {
    expect(first).toMatchObject({
      transitionOut: { type: 'dissolve', duration: 1 },
      extension: { before: 0, after: 0.5, padBefore: 0, padAfter: 0 },
    });
  });

  it('thiếu nguồn hai đầu thì đứng khung (pad) phần còn thiếu', () => {
    // b bắt đầu ở giây 8 của nguồn 10 giây: đủ 0,5 giây phía trước, không còn nguồn phía sau.
    expect(second).toMatchObject({ extension: { before: 0.5, padBefore: 0 } });
    const shortHead = toRenderPlan(
      {
        tracks: [
          {
            id: 'main',
            muted: false,
            clips: [
              {
                id: 'a',
                kind: 'video',
                assetId: 'video',
                start: 0,
                trimStart: 0,
                trimEnd: 2,
                transition: { type: 'slide', duration: 1 },
              },
              { id: 'b', kind: 'video', assetId: 'video', start: 2, trimStart: 0.2, trimEnd: 2 },
            ],
          },
        ],
      },
      sourceAssets,
      1080,
    );
    // Clip sau dài 1,8 giây nên chuyển cảnh kẹp còn 0,9 giây; chỉ có 0,2 giây nguồn phía trước.
    const head = shortHead.tracks[0]?.layers[1];
    const extension = head?.type === 'media' ? head.extension : undefined;
    expect(extension?.before).toBeCloseTo(0.45);
    expect(extension?.padBefore).toBeCloseTo(0.25);
    expect(extension?.after).toBe(0);
  });

  it('mờ qua màu kẹp theo nửa clip ngắn hơn và không chạy thêm nguồn; clip cuối, track phủ bỏ chuyển cảnh', () => {
    expect(second).toMatchObject({ transitionOut: { type: 'fade-black', duration: 1 } });
    expect(second?.type === 'media' ? second.extension?.after : undefined).toBe(0);
    expect(third?.type === 'media' ? third.transitionOut : 'x').toBeUndefined();
    expect(third?.type === 'media' ? third.extension : 'x').toBeUndefined();
    const overlay = plan.tracks[1]?.layers[0];
    expect(overlay?.type === 'media' ? overlay.transitionOut : 'x').toBeUndefined();
  });
});
