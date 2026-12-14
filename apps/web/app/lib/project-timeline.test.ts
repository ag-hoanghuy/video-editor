import { describe, expect, it } from 'vitest';
import type { LocalMediaItem } from './local-media';
import { fromProjectTimeline, getProjectSaveKey, toProjectTimeline } from './project-timeline';
import { mainTimelineTrackId, type TimelineTrack } from './timeline-tracks';

const canvas = { width: 1080, height: 1920 };

function media(id: string, assetId: string | null): LocalMediaItem {
  return {
    id,
    kind: 'video',
    name: `${id}.mp4`,
    size: 1,
    contentType: 'video/mp4',
    file: null,
    objectUrl: `blob:${id}`,
    duration: 10,
    width: 1920,
    height: 1080,
    thumbnailUrl: null,
    status: 'ready',
    errorMessage: null,
    assetId,
    proxyStatus: null,
    upload: { status: 'uploaded', progress: 100, errorMessage: null },
  };
}

const tracks: TimelineTrack[] = [
  {
    id: mainTimelineTrackId,
    muted: false,
    clips: [{ id: 'c1', mediaId: 'local-1', kind: 'video', start: 0, trimStart: 1, trimEnd: 6 }],
  },
  {
    id: 'overlay',
    muted: true,
    clips: [{ id: 'c2', mediaId: 'asset-2', kind: 'image', start: 2, trimStart: 0, trimEnd: 5 }],
  },
];

describe('toProjectTimeline', () => {
  it('đổi id tạm của tệp vừa nhập sang assetId trên máy chủ', () => {
    const timeline = toProjectTimeline(
      tracks,
      [media('local-1', 'asset-1'), media('asset-2', 'asset-2')],
      canvas,
    );

    expect(timeline?.tracks.map((track) => track.clips.map((clip) => clip.assetId))).toEqual([
      ['asset-1'],
      ['asset-2'],
    ]);
    expect(timeline?.tracks[1]).toMatchObject({ id: 'overlay', muted: true });
  });

  it('tệp chưa tải lên xong (chưa có assetId) thì chưa lưu được', () => {
    expect(toProjectTimeline(tracks, [media('local-1', null)], canvas)).toBeNull();
  });

  it('clip mở từ dự án mà thư viện chưa nạp kịp thì giữ nguyên assetId', () => {
    expect(
      toProjectTimeline(tracks, [media('local-1', 'asset-1')], canvas)?.tracks[1]?.clips[0]
        ?.assetId,
    ).toBe('asset-2');
  });
});

describe('fromProjectTimeline', () => {
  it('mở lại dự án: clip tham chiếu mục thư viện bằng assetId, giữ vị trí và điểm cắt', () => {
    const timeline = toProjectTimeline(tracks, [media('local-1', 'asset-1')], canvas)!;
    const { tracks: reopened, canvas: reopenedCanvas } = fromProjectTimeline(timeline);

    expect(reopenedCanvas).toEqual(canvas);

    expect(reopened[0]?.clips[0]).toEqual({
      id: 'c1',
      mediaId: 'asset-1',
      kind: 'video',
      start: 0,
      trimStart: 1,
      trimEnd: 6,
    });
    expect(reopened[1]).toMatchObject({ id: 'overlay', muted: true });
  });

  it('dữ liệu thiếu track chính thì mở thành timeline trống thay vì hỏng', () => {
    expect(fromProjectTimeline({ tracks: [] })).toEqual({
      tracks: [{ id: mainTimelineTrackId, clips: [], muted: false }],
      canvas: { width: 1920, height: 1080 },
      background: '#000000',
    });
  });

  it('màu nền: nền đen không lưu trường background, màu khác lưu và mở lại đúng', () => {
    const black = toProjectTimeline(tracks, [media('local-1', 'asset-1')], canvas)!;
    const white = toProjectTimeline(tracks, [media('local-1', 'asset-1')], canvas, '#FFFFFF')!;

    expect(black).not.toHaveProperty('background');
    expect(white.background).toBe('#FFFFFF');
    expect(fromProjectTimeline(white).background).toBe('#FFFFFF');
  });

  it('tốc độ: 1× không lưu trường speed, tốc độ khác lưu và mở lại đúng', () => {
    const fast = [{ ...tracks[0]!, clips: [{ ...tracks[0]!.clips[0]!, speed: 2.5 }] }];
    const normal = [{ ...tracks[0]!, clips: [{ ...tracks[0]!.clips[0]!, speed: 1 }] }];
    const saved = toProjectTimeline(fast, [media('local-1', 'asset-1')], canvas)!;

    expect(saved.tracks[0]?.clips[0]?.speed).toBe(2.5);
    expect(fromProjectTimeline(saved).tracks[0]?.clips[0]?.speed).toBe(2.5);
    expect(
      toProjectTimeline(normal, [media('local-1', 'asset-1')], canvas)!.tracks[0]?.clips[0],
    ).not.toHaveProperty('speed');
  });
});

describe('chữ và vị trí', () => {
  it('lưu clip chữ không cần assetId, giữ nội dung, kiểu chữ và vị trí; mở lại y nguyên', () => {
    const withText: TimelineTrack[] = [
      tracks[0]!,
      {
        id: 'text-track',
        muted: false,
        clips: [
          {
            id: 't1',
            mediaId: '',
            kind: 'text',
            start: 1,
            trimStart: 0,
            trimEnd: 5,
            transform: { scale: 1, x: 0.2, y: -0.5 },
            text: { content: 'Xin chào', size: 12, color: '#FFCC00', bold: false },
          },
        ],
      },
    ];
    const timeline = toProjectTimeline(withText, [media('local-1', 'asset-1')], canvas)!;

    expect(timeline.tracks[1]?.clips[0]).toEqual({
      id: 't1',
      kind: 'text',
      start: 1,
      trimStart: 0,
      trimEnd: 5,
      transform: { scale: 1, x: 0.2, y: -0.5 },
      text: { content: 'Xin chào', size: 12, color: '#FFCC00', bold: false },
    });
    expect(fromProjectTimeline(timeline).tracks[1]?.clips[0]).toEqual(withText[1]?.clips[0]);
  });
});

describe('getProjectSaveKey', () => {
  it('đổi tên hoặc timeline thì khóa khác nhau để biết cần lưu', () => {
    const timeline = { tracks: [{ id: mainTimelineTrackId, muted: false, clips: [] }] };

    expect(getProjectSaveKey('A', timeline)).toBe(getProjectSaveKey('A', timeline));
    expect(getProjectSaveKey('A', timeline)).not.toBe(getProjectSaveKey('B', timeline));
  });
});

describe('âm thanh', () => {
  it('lưu track âm thanh, âm lượng và fade; mở lại y nguyên', () => {
    const withMusic: TimelineTrack[] = [
      {
        ...tracks[0]!,
        clips: [{ ...tracks[0]!.clips[0]!, volume: 0.5, fadeIn: 1 }],
      },
      {
        id: 'music',
        kind: 'audio',
        muted: false,
        clips: [
          {
            id: 'm1',
            mediaId: 'asset-3',
            kind: 'audio',
            start: 0,
            trimStart: 5,
            trimEnd: 35,
            volume: 0.8,
            fadeIn: 2,
            fadeOut: 3,
          },
        ],
      },
    ];
    const timeline = toProjectTimeline(withMusic, [media('local-1', 'asset-1')], canvas)!;

    expect(timeline.tracks[0]?.clips[0]).toMatchObject({ volume: 0.5, fadeIn: 1 });
    expect(timeline.tracks[0]?.clips[0]).not.toHaveProperty('fadeOut');
    expect(timeline.tracks[1]).toEqual({
      id: 'music',
      kind: 'audio',
      muted: false,
      clips: [
        {
          id: 'm1',
          kind: 'audio',
          assetId: 'asset-3',
          start: 0,
          trimStart: 5,
          trimEnd: 35,
          volume: 0.8,
          fadeIn: 2,
          fadeOut: 3,
        },
      ],
    });
    expect(fromProjectTimeline(timeline).tracks[1]).toEqual(withMusic[1]);
  });
});

describe('chuyển cảnh', () => {
  it('lưu chuyển cảnh của clip trái và mở lại y nguyên; clip không có thì không lưu trường', () => {
    const withTransition = [
      {
        ...tracks[0]!,
        clips: [{ ...tracks[0]!.clips[0]!, transition: { type: 'wipe' as const, duration: 0.8 } }],
      },
    ];
    const saved = toProjectTimeline(withTransition, [media('local-1', 'asset-1')], canvas)!;

    expect(saved.tracks[0]?.clips[0]?.transition).toEqual({ type: 'wipe', duration: 0.8 });
    expect(fromProjectTimeline(saved).tracks[0]?.clips[0]?.transition).toEqual({
      type: 'wipe',
      duration: 0.8,
    });
    expect(
      toProjectTimeline(tracks, [media('local-1', 'asset-1')], canvas)!.tracks[0]?.clips[0],
    ).not.toHaveProperty('transition');
  });
});
