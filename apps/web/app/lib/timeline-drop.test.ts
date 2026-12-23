import { describe, expect, it } from 'vitest';
import type { TimelineClip } from './timeline';
import {
  getMediaInsertion,
  resolveTimelineDrop,
  snapTimelineClipStart,
  toTimelineDropTarget,
} from './timeline-drop';
import { mainTimelineTrackId, type TimelineTrack } from './timeline-tracks';

function clip(id: string, start: number, duration: number): TimelineClip {
  return { id, mediaId: `media-${id}`, kind: 'video', start, trimStart: 0, trimEnd: duration };
}

const tracks: TimelineTrack[] = [
  { id: mainTimelineTrackId, clips: [clip('a', 0, 10), clip('b', 10, 6)], muted: false },
  { id: 'overlay', clips: [clip('c', 4, 3)], muted: false },
];
// Bố cục dọc trên màn hình: vùng tạo track mới tới y=40, track phủ 40–90, track chính 96–160.
const lanes = [
  { trackId: 'overlay', top: 40, bottom: 90 },
  { trackId: mainTimelineTrackId, top: 96, bottom: 160 },
];
const base = {
  tracks,
  lanes,
  newTrackZoneBottom: 40,
  snapTargets: [] as number[],
  snapThresholdSeconds: 0.5,
};

describe('resolveTimelineDrop', () => {
  it('thả trên track chính chèn theo vị trí so với tâm clip', () => {
    expect(
      resolveTimelineDrop({
        ...base,
        pointerTime: 4,
        pointerY: 120,
        subject: { clipId: null, duration: 5, grabOffset: 0, isAudio: false },
      }),
    ).toEqual({ kind: 'main', index: 0, time: 0 });
    expect(
      resolveTimelineDrop({
        ...base,
        pointerTime: 12,
        pointerY: 120,
        subject: { clipId: null, duration: 5, grabOffset: 0, isAudio: false },
      }),
    ).toEqual({ kind: 'main', index: 1, time: 10 });
  });

  it('kéo clip trong track chính thì bỏ chính nó ra khi tính chỗ chèn', () => {
    expect(
      resolveTimelineDrop({
        ...base,
        pointerTime: 5,
        pointerY: 120,
        subject: { clipId: 'a', duration: 10, grabOffset: 5, isAudio: false },
      }),
    ).toEqual({ kind: 'main', index: 1, time: 6 });
  });

  it('kéo sang track khác thì clip theo đúng con trỏ, không hút về thời điểm cũ', () => {
    expect(
      resolveTimelineDrop({
        ...base,
        pointerTime: 5.3,
        pointerY: 20,
        subject: { clipId: 'c', duration: 3, grabOffset: 1, isAudio: false },
      }),
    ).toMatchObject({ kind: 'new-track', start: 4.3 });
  });

  it('thả trên track phủ đặt theo mép trái và báo khi phải tạo track mới', () => {
    expect(
      resolveTimelineDrop({
        ...base,
        pointerTime: 9,
        pointerY: 60,
        subject: { clipId: null, duration: 2, grabOffset: 1, isAudio: false },
      }),
    ).toEqual({ kind: 'track', trackId: 'overlay', start: 8, duration: 2, createsTrack: false });
    expect(
      resolveTimelineDrop({
        ...base,
        pointerTime: 5,
        pointerY: 60,
        subject: { clipId: null, duration: 2, grabOffset: 0, isAudio: false },
      }),
    ).toMatchObject({ kind: 'track', createsTrack: true });
  });

  it('kéo lên vùng trên cùng thì tạo track mới, không cho bắt đầu trước giây 0', () => {
    expect(
      resolveTimelineDrop({
        ...base,
        pointerTime: 1,
        pointerY: 20,
        subject: { clipId: null, duration: 2, grabOffset: 3, isAudio: false },
      }),
    ).toEqual({ kind: 'new-track', start: 0, duration: 2 });
  });

  it('chuột nằm giữa hai track thì chọn track gần nhất', () => {
    expect(
      resolveTimelineDrop({
        ...base,
        pointerTime: 12,
        pointerY: 94,
        subject: { clipId: null, duration: 1, grabOffset: 0, isAudio: false },
      }),
    ).toMatchObject({ kind: 'main' });
  });

  it('chuyển bản xem trước thành đích thả cho reducer', () => {
    expect(
      toTimelineDropTarget({
        kind: 'track',
        trackId: 'overlay',
        start: 8,
        duration: 2,
        createsTrack: false,
      }),
    ).toEqual({
      kind: 'track',
      trackId: 'overlay',
      start: 8,
    });
  });
});

describe('snapTimelineClipStart', () => {
  it('hút mép trái hoặc mép phải, chọn mép gần mốc hơn', () => {
    expect(snapTimelineClipStart(9.8, 2, [10], 0.5)).toBe(10);
    expect(snapTimelineClipStart(7.7, 2, [10], 0.5)).toBe(8);
    expect(snapTimelineClipStart(5, 2, [10], 0.5)).toBe(5);
  });
});

describe('getMediaInsertion', () => {
  const video = { duration: 5, isAudio: false };
  const music = { duration: 4, isAudio: true };

  it('hình chèn trước hoặc sau clip tại playhead tùy nửa đầu hay nửa sau', () => {
    expect(getMediaInsertion(tracks, 4, video)).toEqual({
      target: { kind: 'main', index: 0 },
      time: 0,
    });
    expect(getMediaInsertion(tracks, 6, video)).toEqual({
      target: { kind: 'main', index: 1 },
      time: 10,
    });
    expect(getMediaInsertion(tracks, 16, video)).toEqual({
      target: { kind: 'main', index: 2 },
      time: 16,
    });
  });

  it('nhạc đặt tại playhead, dùng track còn chỗ rồi mới tạo track mới', () => {
    const withMusic: TimelineTrack[] = [
      ...tracks,
      { id: 'music', kind: 'audio', clips: [clip('m', 0, 8)], muted: false },
    ];

    expect(getMediaInsertion(withMusic, 9, music)).toEqual({
      target: { kind: 'track', trackId: 'music', start: 9 },
      time: 9,
    });
    expect(getMediaInsertion(withMusic, 2, music)).toEqual({
      target: { kind: 'new-audio-track', start: 2 },
      time: 2,
    });
  });
});

describe('kéo nhạc', () => {
  const withMusic: TimelineTrack[] = [
    ...tracks,
    { id: 'music', kind: 'audio', clips: [clip('m', 0, 8)], muted: false },
  ];
  // Track âm thanh nằm dưới track chính: 166–210.
  const musicLanes = [...lanes, { trackId: 'music', top: 166, bottom: 210 }];
  const audioBase = { ...base, tracks: withMusic, lanes: musicLanes };
  const audioSubject = { clipId: null, duration: 4, grabOffset: 0, isAudio: true };

  it('nhạc thả trên track âm thanh vào đúng track đó, chỗ đã có nhạc thì báo tạo track mới', () => {
    expect(
      resolveTimelineDrop({ ...audioBase, pointerTime: 9, pointerY: 190, subject: audioSubject }),
    ).toEqual({ kind: 'track', trackId: 'music', start: 9, duration: 4, createsTrack: false });
    expect(
      resolveTimelineDrop({ ...audioBase, pointerTime: 2, pointerY: 190, subject: audioSubject }),
    ).toMatchObject({ kind: 'track', trackId: 'music', createsTrack: true });
  });

  it('nhạc thả lên track hình hoặc vùng track mới thì tạo track âm thanh mới', () => {
    for (const pointerY of [20, 60, 120]) {
      expect(
        resolveTimelineDrop({ ...audioBase, pointerTime: 3, pointerY, subject: audioSubject }),
      ).toEqual({ kind: 'new-audio-track', start: 3, duration: 4 });
    }
    expect(toTimelineDropTarget({ kind: 'new-audio-track', start: 3, duration: 4 })).toEqual({
      kind: 'new-audio-track',
      start: 3,
    });
  });

  it('video thả xuống vùng track âm thanh thì chèn vào track chính', () => {
    expect(
      resolveTimelineDrop({
        ...audioBase,
        pointerTime: 12,
        pointerY: 190,
        subject: { clipId: null, duration: 5, grabOffset: 0, isAudio: false },
      }),
    ).toEqual({ kind: 'main', index: 1, time: 10 });
  });
});
