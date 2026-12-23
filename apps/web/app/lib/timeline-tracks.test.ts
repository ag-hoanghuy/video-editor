import { describe, expect, it } from 'vitest';
import type { TimelineClip } from './timeline';
import {
  addTimelineClip,
  createTextClip,
  areTimelineSegmentsEquivalent,
  createTimelineClip,
  createTimelineTracks,
  deleteTimelineTrackClip,
  finishTimelineTrim,
  getMainTrackPlaybackSegments,
  getTimelineCutTarget,
  getTimelineTracksDuration,
  getTimelineTrimSnapTargets,
  mainTimelineTrackId,
  moveTimelineClip,
  removeTimelineClipSide,
  setTimelineClipSpeed,
  splitTimelineTrackClip,
  toggleTimelineTrackMute,
  trimTimelineTrackClip,
  updateTimelineClip,
  type TimelineTrack,
} from './timeline-tracks';

function clip(
  id: string,
  start: number,
  trimStart: number,
  trimEnd: number,
  kind: TimelineClip['kind'] = 'video',
): TimelineClip {
  return { id, mediaId: `media-${id}`, kind, start, trimStart, trimEnd };
}

// Track chính: A (0–5), B (5–12); track phủ: C (2–4) và D (8–10).
function sampleTracks(): TimelineTrack[] {
  return [
    { id: mainTimelineTrackId, clips: [clip('a', 0, 0, 5), clip('b', 5, 2, 9)], muted: false },
    { id: 'overlay', clips: [clip('c', 2, 0, 2), clip('d', 8, 10, 12)], muted: false },
  ];
}

const starts = (track: TimelineTrack | undefined) =>
  track?.clips.map((item) => [item.id, item.start]);

describe('tạo clip', () => {
  it('ảnh mặc định dài 5 giây, video lấy thời lượng thật', () => {
    expect(createTimelineClip('image', 'image', null)).toMatchObject({
      kind: 'image',
      trimStart: 0,
      trimEnd: 5,
    });
    expect(createTimelineClip('video', 'video', 12.5)).toMatchObject({
      kind: 'video',
      trimEnd: 12.5,
    });
    expect(createTimelineClip('video', 'video', null)).toBeNull();
  });
});

describe('thêm clip', () => {
  it('track chính chèn theo thứ tự và dồn các clip phía sau', () => {
    const tracks = addTimelineClip(
      sampleTracks(),
      clip('n', 0, 0, 3),
      { kind: 'main', index: 1 },
      'new',
    );

    expect(starts(tracks[0])).toEqual([
      ['a', 0],
      ['n', 5],
      ['b', 8],
    ]);
  });

  it('track phủ đặt đúng vị trí thả, giữ khoảng trống', () => {
    const tracks = addTimelineClip(
      sampleTracks(),
      clip('n', 0, 0, 2),
      { kind: 'track', trackId: 'overlay', start: 5 },
      'new',
    );

    expect(starts(tracks[1])).toEqual([
      ['c', 2],
      ['n', 5],
      ['d', 8],
    ]);
  });

  it('thả đè lên clip có sẵn thì tạo track mới ngay phía trên', () => {
    const tracks = addTimelineClip(
      sampleTracks(),
      clip('n', 0, 0, 2),
      { kind: 'track', trackId: 'overlay', start: 3 },
      'new',
    );

    expect(tracks.map((track) => track.id)).toEqual([mainTimelineTrackId, 'overlay', 'new']);
    expect(starts(tracks[2])).toEqual([['n', 3]]);
  });

  it('thả vào vùng trên cùng thì tạo track mới trên cùng', () => {
    const tracks = addTimelineClip(
      sampleTracks(),
      clip('n', 0, 0, 2),
      { kind: 'new-track', start: 1 },
      'top',
    );

    expect(tracks.at(-1)).toMatchObject({ id: 'top', muted: false });
    expect(getTimelineTracksDuration(tracks)).toBe(12);
  });
});

describe('di chuyển clip', () => {
  it('kéo clip phủ cuối cùng xuống track chính thì track phủ rỗng tự mất', () => {
    const onlyOverlay = [
      { id: mainTimelineTrackId, clips: [clip('a', 0, 0, 5)], muted: false },
      { id: 'overlay', clips: [clip('c', 2, 0, 2)], muted: false },
    ];
    const tracks = moveTimelineClip(onlyOverlay, 'c', { kind: 'main', index: 0 }, 'new');

    expect(tracks?.map((track) => track.id)).toEqual([mainTimelineTrackId]);
    expect(starts(tracks?.[0])).toEqual([
      ['c', 0],
      ['a', 2],
    ]);
  });

  it('kéo clip khỏi track chính thì các clip còn lại dồn lên', () => {
    const tracks = moveTimelineClip(sampleTracks(), 'a', { kind: 'new-track', start: 20 }, 'new');

    expect(starts(tracks?.[0])).toEqual([['b', 0]]);
    expect(starts(tracks?.[2])).toEqual([['a', 20]]);
  });

  it('đổi vị trí trong cùng track phủ không bị coi là đè lên chính nó', () => {
    const tracks = moveTimelineClip(
      sampleTracks(),
      'c',
      { kind: 'track', trackId: 'overlay', start: 2.5 },
      'new',
    );

    expect(tracks).toHaveLength(2);
    expect(starts(tracks?.[1])).toEqual([
      ['c', 2.5],
      ['d', 8],
    ]);
  });
});

describe('cắt mép', () => {
  it('track phủ: kéo mép trái thì mép trái chạy, mép phải đứng yên, không đè clip trước', () => {
    const tracks = trimTimelineTrackClip(sampleTracks(), 'd', 'start', 11, 60);
    const extended = trimTimelineTrackClip(sampleTracks(), 'd', 'start', 0, 60);

    expect(tracks[1]?.clips[1]).toMatchObject({ start: 9, trimStart: 11, trimEnd: 12 });
    // Mép trái kéo ra ngoài dừng ở cuối clip C (giây 4).
    expect(extended[1]?.clips[1]).toMatchObject({ start: 4, trimStart: 6 });
  });

  it('track phủ: kéo mép phải không vượt qua clip phía sau', () => {
    const tracks = trimTimelineTrackClip(sampleTracks(), 'c', 'end', 20, 60);

    expect(tracks[1]?.clips[0]).toMatchObject({ start: 2, trimEnd: 6 });
  });

  it('track chính: kéo mép trái chưa dồn ngay, thả chuột mới dồn', () => {
    const dragging = trimTimelineTrackClip(sampleTracks(), 'b', 'start', 4, 60);

    expect(starts(dragging[0])).toEqual([
      ['a', 0],
      ['b', 7],
    ]);
    expect(starts(finishTimelineTrim(dragging)[0])).toEqual([
      ['a', 0],
      ['b', 5],
    ]);
  });

  it('track chính: kéo mép phải dồn các clip phía sau ngay', () => {
    const tracks = trimTimelineTrackClip(sampleTracks(), 'a', 'end', 3, 60);

    expect(starts(tracks[0])).toEqual([
      ['a', 0],
      ['b', 3],
    ]);
  });

  it('ảnh và chữ nới mép trái ra trước điểm đầu, mép phải đứng yên', () => {
    for (const kind of ['image', 'text'] as const) {
      const tracks: TimelineTrack[] = [
        ...createTimelineTracks(),
        { id: 'overlay', clips: [clip('x', 15, 0, 5, kind)], muted: false },
      ];
      const extended = trimTimelineTrackClip(tracks, 'x', 'start', -15, 3600);
      const limited = trimTimelineTrackClip(tracks, 'x', 'start', -30, 3600);

      expect(extended[1]?.clips[0]).toMatchObject({ start: 0, trimStart: 0, trimEnd: 20 });
      expect(limited[1]?.clips[0]).toMatchObject({ start: 0, trimStart: 0, trimEnd: 20 });
    }
  });

  it('nới mép trái chữ dừng ở clip phía trước; video dừng ở đầu tệp gốc', () => {
    const tracks: TimelineTrack[] = [
      ...createTimelineTracks(),
      {
        id: 'overlay',
        clips: [clip('p', 2, 0, 4, 'text'), clip('x', 10, 0, 5, 'text'), clip('v', 30, 3, 8)],
        muted: false,
      },
    ];

    expect(trimTimelineTrackClip(tracks, 'x', 'start', -9, 3600)[1]?.clips[1]).toMatchObject({
      start: 6,
      trimStart: 0,
      trimEnd: 9,
    });
    expect(trimTimelineTrackClip(tracks, 'v', 'start', -9, 60)[1]?.clips[2]).toMatchObject({
      start: 27,
      trimStart: 0,
      trimEnd: 8,
    });
  });

  it('track chính: nới mép trái clip đầu thì đứng ở 0 và đẩy clip sau ra', () => {
    const tracks: TimelineTrack[] = [
      {
        id: mainTimelineTrackId,
        clips: [clip('i', 0, 0, 5, 'image'), clip('b', 5, 0, 5)],
        muted: false,
      },
    ];
    const extended = trimTimelineTrackClip(tracks, 'i', 'start', -3, 3600);

    expect(extended[0]?.clips[0]).toMatchObject({ start: 0, trimStart: 0, trimEnd: 8 });
    expect(starts(extended[0])).toEqual([
      ['i', 0],
      ['b', 8],
    ]);
    expect(starts(finishTimelineTrim(extended)[0])).toEqual(starts(extended[0]));
  });

  it('mép phải kéo trên track chính không lấy clip sau làm mốc hút vì chúng dồn theo', () => {
    expect(getTimelineTrimSnapTargets(sampleTracks(), 'a', 'end', 7)).not.toContain(12);
    expect(getTimelineTrimSnapTargets(sampleTracks(), 'c', 'start', 7)).toEqual(
      expect.arrayContaining([7, 0, 5, 12, 8, 10]),
    );
  });
});

describe('tách và xóa', () => {
  it('tách clip phủ giữ đúng vị trí hai nửa', () => {
    const tracks = splitTimelineTrackClip(sampleTracks(), 'd', 11, 'left', 'right');

    expect(
      tracks?.[1]?.clips.map((item) => [item.id, item.start, item.trimStart, item.trimEnd]),
    ).toEqual([
      ['c', 2, 0, 2],
      ['left', 8, 10, 11],
      ['right', 9, 11, 12],
    ]);
  });

  it('xóa phần bên trái trên track phủ giữ mép phải, trên track chính thì dồn', () => {
    const overlay = removeTimelineClipSide(sampleTracks(), 'd', 'left', 11);
    const main = removeTimelineClipSide(sampleTracks(), 'b', 'left', 4);

    expect(overlay?.[1]?.clips[1]).toMatchObject({ start: 9, trimStart: 11 });
    expect(main?.[0]?.clips[1]).toMatchObject({ start: 5, trimStart: 4 });
  });

  it('xóa clip phủ để lại khoảng trống, xóa clip chính thì dồn', () => {
    expect(starts(deleteTimelineTrackClip(sampleTracks(), 'c')[1])).toEqual([['d', 8]]);
    expect(starts(deleteTimelineTrackClip(sampleTracks(), 'a')[0])).toEqual([['b', 0]]);
  });

  it('chọn clip để cắt: ưu tiên clip đang chọn, rồi track chính', () => {
    expect(getTimelineCutTarget(sampleTracks(), 3, 'c')?.clip.id).toBe('c');
    expect(getTimelineCutTarget(sampleTracks(), 3, null)?.clip.id).toBe('a');
    expect(getTimelineCutTarget(sampleTracks(), 3, 'd')?.clip.id).toBe('a');
    expect(getTimelineCutTarget(sampleTracks(), 5, null)).toBeNull();
  });
});

describe('đoạn phát của track chính', () => {
  it('bộ phát chính chỉ phát track chính; lớp phủ hiển thị riêng', () => {
    const segments = getMainTrackPlaybackSegments(sampleTracks());

    expect(
      segments.map((segment) => [
        segment.clipId,
        segment.start,
        segment.trimStart,
        segment.trimEnd,
      ]),
    ).toEqual([
      ['a', 0, 0, 5],
      ['b', 5, 2, 9],
    ]);
  });

  it('sau khi track chính hết mà lớp phủ còn thì là khoảng trống', () => {
    const tracks = addTimelineClip(
      createTimelineTracks(),
      clip('x', 0, 0, 2),
      { kind: 'new-track', start: 3 },
      'top',
    );

    expect(
      getMainTrackPlaybackSegments(tracks).map((segment) => [
        segment.kind,
        segment.start,
        segment.trimEnd - segment.trimStart,
      ]),
    ).toEqual([['gap', 0, 5]]);
  });

  it('tắt tiếng track chính không làm đổi cấu trúc phát', () => {
    const before = getMainTrackPlaybackSegments(sampleTracks());
    const after = getMainTrackPlaybackSegments(
      toggleTimelineTrackMute(sampleTracks(), mainTimelineTrackId),
    );

    expect(after.every((segment) => segment.muted)).toBe(true);
    expect(areTimelineSegmentsEquivalent(before, after)).toBe(true);
  });
});

describe('clip chữ và thuộc tính', () => {
  it('chữ mặc định dài 3 giây, trắng, đậm, đặt tại playhead', () => {
    expect(createTextClip(7)).toMatchObject({
      kind: 'text',
      mediaId: '',
      start: 7,
      trimStart: 0,
      trimEnd: 3,
      text: { content: 'Nhập chữ', size: 10, color: '#FFFFFF', bold: true },
    });
  });

  it('thả chữ vào track chính thì tạo track mới, không đẩy video', () => {
    const text = { ...createTextClip(2), id: 'text' };
    const tracks = addTimelineClip(sampleTracks(), text, { kind: 'main', index: 0 }, 'new');

    expect(starts(tracks[0])).toEqual([
      ['a', 0],
      ['b', 5],
    ]);
    expect(starts(tracks.at(-1))).toEqual([['text', 2]]);
  });

  it('cập nhật vị trí và kiểu chữ của đúng clip', () => {
    const tracks = updateTimelineClip(sampleTracks(), 'c', {
      transform: { scale: 0.5, x: 0.3, y: -0.2 },
    });

    expect(tracks[1]?.clips[0]?.transform).toEqual({ scale: 0.5, x: 0.3, y: -0.2 });
    expect(tracks[1]?.clips[1]?.transform).toBeUndefined();
  });
});

describe('track âm thanh', () => {
  const music = (id: string, start: number, duration: number): TimelineClip =>
    clip(id, start, 0, duration, 'audio');

  it('nhạc thả ở đâu ngoài track âm thanh cũng tạo track âm thanh mới', () => {
    const fromMain = addTimelineClip(
      sampleTracks(),
      music('m', 0, 30),
      { kind: 'main', index: 0 },
      'm1',
    );
    const fromOverlay = addTimelineClip(
      sampleTracks(),
      music('m', 0, 30),
      { kind: 'track', trackId: 'overlay', start: 3 },
      'm1',
    );

    expect(fromMain[2]).toMatchObject({ id: 'm1', kind: 'audio', clips: [{ id: 'm', start: 0 }] });
    expect(fromMain[0]?.clips.map((item) => item.id)).toEqual(['a', 'b']);
    expect(fromOverlay[2]).toMatchObject({ id: 'm1', kind: 'audio', clips: [{ start: 3 }] });
  });

  it('nhạc vào track âm thanh có sẵn; chỗ đã có nhạc thì tạo track âm thanh mới ngay dưới', () => {
    const withMusic = addTimelineClip(
      sampleTracks(),
      music('m', 0, 10),
      { kind: 'new-audio-track', start: 0 },
      'music',
    );
    const placed = addTimelineClip(
      withMusic,
      music('n', 12, 5),
      { kind: 'track', trackId: 'music', start: 12 },
      'other',
    );
    const overlapping = addTimelineClip(
      withMusic,
      music('n', 5, 5),
      { kind: 'track', trackId: 'music', start: 5 },
      'other',
    );

    expect(starts(placed[2])).toEqual([
      ['m', 0],
      ['n', 12],
    ]);
    expect(overlapping.map((track) => [track.id, track.kind])).toEqual([
      [mainTimelineTrackId, undefined],
      ['overlay', undefined],
      ['music', 'audio'],
      ['other', 'audio'],
    ]);
  });

  it('video, ảnh, chữ thả vào track âm thanh thì thành track hình mới', () => {
    const withMusic = addTimelineClip(
      sampleTracks(),
      music('m', 0, 10),
      { kind: 'new-audio-track', start: 0 },
      'music',
    );
    const next = addTimelineClip(
      withMusic,
      clip('v', 0, 0, 3),
      { kind: 'track', trackId: 'music', start: 4 },
      'visual',
    );

    expect(next.find((track) => track.id === 'visual')).toMatchObject({
      clips: [{ id: 'v', start: 4 }],
    });
    expect(next.find((track) => track.id === 'visual')?.kind).toBeUndefined();
    expect(next.find((track) => track.id === 'music')?.clips.map((item) => item.id)).toEqual(['m']);
  });

  it('tách clip thì nửa trái giữ fade in, nửa phải giữ fade out; âm lượng giữ cho cả hai', () => {
    const withFades: TimelineTrack[] = [
      { id: mainTimelineTrackId, clips: [], muted: false },
      {
        id: 'music',
        kind: 'audio',
        muted: false,
        clips: [{ ...music('m', 0, 20), volume: 0.6, fadeIn: 2, fadeOut: 3 }],
      },
    ];
    const split = splitTimelineTrackClip(withFades, 'm', 8, 'left', 'right');

    expect(split?.[1]?.clips).toEqual([
      expect.objectContaining({ id: 'left', volume: 0.6, fadeIn: 2, fadeOut: undefined }),
      expect.objectContaining({ id: 'right', volume: 0.6, fadeIn: undefined, fadeOut: 3 }),
    ]);
  });

  it('đoạn phát của track chính mang theo âm lượng và fade để bộ phát áp dụng', () => {
    const tracks = updateTimelineClip(sampleTracks(), 'a', { volume: 0.5, fadeOut: 1 });

    expect(getMainTrackPlaybackSegments(tracks)[0]).toMatchObject({
      clipId: 'a',
      volume: 0.5,
      fadeOut: 1,
    });
  });
});

describe('tốc độ clip', () => {
  it('track chính: 2× thì clip ngắn còn nửa, các clip phía sau dồn lên', () => {
    const tracks = setTimelineClipSpeed(sampleTracks(), 'a', 2);

    expect(tracks[0]?.clips[0]).toMatchObject({ id: 'a', speed: 2, trimStart: 0, trimEnd: 5 });
    expect(starts(tracks[0])).toEqual([
      ['a', 0],
      ['b', 2.5],
    ]);
    // Track chính kết thúc ở 2,5 + 7 = 9,5; track phủ (D tới giây 10) không đổi.
    expect(getTimelineTracksDuration(tracks.slice(0, 1))).toBe(9.5);
  });

  it('track phủ: chậm lại mà đè clip sau thì đẩy các clip phía sau lùi cùng một khoảng', () => {
    // C (2–4) chạy 0,25× dài 8 giây, tới 10, đè D (8–10) 2 giây → D thành 10–12.
    const slowed = setTimelineClipSpeed(sampleTracks(), 'c', 0.25);

    expect(starts(slowed[1])).toEqual([
      ['c', 2],
      ['d', 10],
    ]);

    // Nhanh lên thì để lại khoảng trống, không kéo clip sau lại gần.
    expect(starts(setTimelineClipSpeed(sampleTracks(), 'c', 2)[1])).toEqual([
      ['c', 2],
      ['d', 8],
    ]);
  });

  it('kẹp 0,1–10×, 1× thì bỏ trường speed; ảnh và chữ không đổi tốc độ', () => {
    expect(setTimelineClipSpeed(sampleTracks(), 'a', 50)[0]?.clips[0]?.speed).toBe(10);
    expect(setTimelineClipSpeed(sampleTracks(), 'a', 0.01)[0]?.clips[0]?.speed).toBe(0.1);
    expect(setTimelineClipSpeed(sampleTracks(), 'a', 1)[0]?.clips[0]?.speed).toBeUndefined();

    const image = [{ id: mainTimelineTrackId, clips: [clip('i', 0, 0, 5, 'image')], muted: false }];
    expect(setTimelineClipSpeed(image, 'i', 2)[0]?.clips[0]?.speed).toBeUndefined();
  });

  it('fade (giây trên timeline) bị kẹp về nửa độ dài mới khi tăng tốc', () => {
    const withFade = updateTimelineClip(sampleTracks(), 'a', { fadeIn: 2, fadeOut: 1 });
    // 5 giây nguồn chạy 4× còn 1,25 giây → fade tối đa 0,625.
    const fast = setTimelineClipSpeed(withFade, 'a', 4)[0]?.clips[0];

    expect(fast).toMatchObject({ fadeIn: 0.625, fadeOut: 0.625 });
  });

  it('tách clip 2× tại playhead: điểm cắt nguồn và vị trí nửa phải đúng', () => {
    const tracks = setTimelineClipSpeed(sampleTracks(), 'a', 2);
    // Playhead ở giây 1 của timeline = giây 2 của nguồn.
    const target = getTimelineCutTarget(tracks, 1, null);

    expect(target).toMatchObject({ sourceTime: 2 });

    const split = splitTimelineTrackClip(tracks, 'a', 2, 'left', 'right');

    expect(split?.[0]?.clips.slice(0, 2)).toEqual([
      expect.objectContaining({ id: 'left', start: 0, trimStart: 0, trimEnd: 2, speed: 2 }),
      expect.objectContaining({ id: 'right', start: 1, trimStart: 2, trimEnd: 5, speed: 2 }),
    ]);
    expect(starts(split?.[0])?.[2]).toEqual(['b', 2.5]);
  });

  it('cắt mép clip phủ 2×: mép trái dời theo nguồn chia tốc độ, không đè clip trước', () => {
    const tracks = setTimelineClipSpeed(sampleTracks(), 'd', 2);
    // D chạy 2×: nguồn 10–12, timeline 8–9. Cắt mép trái tới nguồn 11 → timeline bắt đầu 8,5.
    const trimmed = trimTimelineTrackClip(tracks, 'd', 'start', 11, 30);

    expect(trimmed[1]?.clips[1]).toMatchObject({ id: 'd', start: 8.5, trimStart: 11 });

    // Kéo mép trái lùi xa: chỉ được tới hết clip C (giây 4) → nguồn 10 - (8 - 4) × 2 = 2.
    const extended = trimTimelineTrackClip(tracks, 'd', 'start', 0, 30);

    expect(extended[1]?.clips[1]).toMatchObject({ id: 'd', start: 4, trimStart: 2 });
  });

  it('đoạn phát track chính mang tốc độ; đổi tốc độ làm đổi cấu trúc phát', () => {
    const tracks = setTimelineClipSpeed(sampleTracks(), 'a', 2);
    const segments = getMainTrackPlaybackSegments(tracks);

    expect(segments[0]).toMatchObject({ clipId: 'a', speed: 2 });
    expect(
      areTimelineSegmentsEquivalent(getMainTrackPlaybackSegments(sampleTracks()), segments),
    ).toBe(false);
  });
});
