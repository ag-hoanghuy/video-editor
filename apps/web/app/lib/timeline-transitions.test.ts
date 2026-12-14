import { describe, expect, it } from 'vitest';
import type { TimelineClip } from './timeline';
import {
  applyTimelineTransitionToAll,
  deleteTimelineTrackClip,
  getTimelineTransitionJoints,
  mainTimelineTrackId,
  moveTimelineClip,
  setTimelineClipSpeed,
  setTimelineTransition,
  splitTimelineTrackClip,
  type TimelineTrack,
} from './timeline-tracks';
import {
  getTransitionFrameEffect,
  getTransitionLabel,
  getTransitionPreviewState,
} from './timeline-transitions';

function clip(id: string, start: number, trimStart: number, trimEnd: number): TimelineClip {
  return { id, mediaId: `media-${id}`, kind: 'video', start, trimStart, trimEnd };
}

// Track chính A (0–4), B (4–10), C (10–12); track phủ D.
function sampleTracks(): TimelineTrack[] {
  return [
    {
      id: mainTimelineTrackId,
      clips: [clip('a', 0, 1, 5), clip('b', 4, 2, 8), clip('c', 10, 0, 2)],
      muted: false,
    },
    { id: 'overlay', clips: [clip('d', 1, 0, 3)], muted: false },
  ];
}

const dissolve = { type: 'dissolve' as const, duration: 0.5 };
const transitionOf = (tracks: TimelineTrack[], clipId: string) =>
  tracks[0]?.clips.find((item) => item.id === clipId)?.transition;

describe('điểm nối và chuyển cảnh trên track chính', () => {
  it('liệt kê điểm nối giữa các clip liền nhau kèm độ dài tối đa = nửa clip ngắn hơn', () => {
    expect(getTimelineTransitionJoints(sampleTracks())).toEqual([
      { leftClipId: 'a', rightClipId: 'b', time: 4, transition: null, maximumDuration: 2 },
      { leftClipId: 'b', rightClipId: 'c', time: 10, transition: null, maximumDuration: 1 },
    ]);
  });

  it('gắn chuyển cảnh vào clip trái, kẹp độ dài theo hai clip; clip cuối và track phủ thì bỏ qua', () => {
    const tracks = setTimelineTransition(sampleTracks(), 'b', { type: 'zoom', duration: 3 });

    expect(transitionOf(tracks, 'b')).toEqual({ type: 'zoom', duration: 1 });
    expect(setTimelineTransition(sampleTracks(), 'c', dissolve)[0]?.clips[2]?.transition).toBe(
      undefined,
    );
    expect(setTimelineTransition(sampleTracks(), 'd', dissolve)[1]?.clips[0]?.transition).toBe(
      undefined,
    );
  });

  it('gỡ chuyển cảnh và áp cho tất cả điểm nối', () => {
    const withTransition = setTimelineTransition(sampleTracks(), 'a', dissolve);
    const removed = setTimelineTransition(withTransition, 'a', null);
    const all = applyTimelineTransitionToAll(sampleTracks(), { type: 'wipe', duration: 1.5 });

    expect(transitionOf(removed, 'a')).toBeUndefined();
    expect(removed[0]?.clips[0]).not.toHaveProperty('transition');
    expect(all[0]?.clips.map((item) => item.transition)).toEqual([
      { type: 'wipe', duration: 1.5 },
      { type: 'wipe', duration: 1 },
      undefined,
    ]);
  });

  it('tách clip: chuyển cảnh ở cuối thuộc nửa phải, giữa hai nửa không có', () => {
    const tracks = setTimelineTransition(sampleTracks(), 'a', dissolve);
    const split = splitTimelineTrackClip(tracks, 'a', 3, 'a1', 'a2');

    expect(transitionOf(split ?? [], 'a1')).toBeUndefined();
    expect(transitionOf(split ?? [], 'a2')).toEqual(dissolve);
  });

  it('clip ngắn đi thì kẹp lại, hai clip quá ngắn hoặc thành clip cuối thì bỏ', () => {
    const tracks = setTimelineTransition(sampleTracks(), 'b', { type: 'slide', duration: 1 });
    const faster = setTimelineClipSpeed(tracks, 'c', 4);
    const lastClipRemoved = deleteTimelineTrackClip(tracks, 'c');

    // C 2 giây ở 4× còn 0,5 giây: tối đa 0,25 giây.
    expect(transitionOf(faster, 'b')).toEqual({ type: 'slide', duration: 0.25 });
    expect(transitionOf(lastClipRemoved, 'b')).toBeUndefined();
  });

  it('kéo clip lên track phủ thì bỏ chuyển cảnh', () => {
    const tracks = setTimelineTransition(sampleTracks(), 'a', dissolve);
    const moved = moveTimelineClip(tracks, 'a', { kind: 'new-track', start: 0 }, 'new');
    const movedClip = moved?.flatMap((track) => track.clips).find((item) => item.id === 'a');

    expect(movedClip).toBeDefined();
    expect(movedClip?.transition).toBeUndefined();
  });
});

describe('hiệu ứng xem trước', () => {
  it('tên tiếng Việt của từng loại', () => {
    expect(getTransitionLabel('fade-white')).toBe('Mờ qua trắng');
    expect(getTransitionLabel('wipe')).toBe('Xóa ngang');
  });

  it('bắt chước xfade: hòa tan, trượt, xóa từ trái sang, mờ qua màu tối nhất ở giữa', () => {
    expect(getTransitionFrameEffect('dissolve', 0.25).incoming).toEqual({ opacity: 0.25 });
    expect(getTransitionFrameEffect('slide', 0.25)).toMatchObject({
      outgoing: { transform: 'translateX(-25%)' },
      incoming: { transform: 'translateX(75%)' },
    });
    expect(getTransitionFrameEffect('wipe', 0.25).incoming).toEqual({
      clipPath: 'inset(0 75% 0 0)',
    });
    expect(getTransitionFrameEffect('fade-black', 0.5).dip).toEqual({
      color: '#000000',
      opacity: 1,
    });
    expect(getTransitionFrameEffect('fade-white', 0.75).dip).toEqual({
      color: '#FFFFFF',
      opacity: 0.5,
    });
    expect(getTransitionFrameEffect('zoom', 0.5)).toMatchObject({
      outgoing: { transform: 'scale(6)' },
      incoming: { opacity: 0 },
    });
  });

  const tracks = setTimelineTransition(sampleTracks(), 'a', { type: 'dissolve', duration: 1 });
  const durations = new Map([
    ['media-a', 20],
    ['media-b', 20],
  ]);

  it('trước điểm nối: bộ phát chính là clip trước, clip sau phát sớm ở lớp trên', () => {
    const state = getTransitionPreviewState(tracks, 3.75, durations);
    const incoming = state.companions.find((companion) => companion.role === 'incoming');

    expect(state.main).toEqual({});
    expect(incoming).toMatchObject({
      isVisible: true,
      effect: { opacity: 0.25 },
      span: { start: 3.5, end: 4, sourceStart: 1.5, speed: 1 },
    });
  });

  it('sau điểm nối: clip trước chạy tiếp ở lớp dưới, clip sau mờ dần hiện', () => {
    const state = getTransitionPreviewState(tracks, 4.25, durations);
    const outgoing = state.companions.find((companion) => companion.role === 'outgoing');

    expect(state.main).toEqual({ opacity: 0.75 });
    expect(outgoing).toMatchObject({
      isVisible: true,
      span: { start: 4, end: 4.5, sourceStart: 5 },
    });
  });

  it('nạp trước clip kia nhưng chưa hiện; ngoài khoảng chuyển cảnh thì không có gì', () => {
    const preload = getTransitionPreviewState(tracks, 2.5, durations);

    expect(preload.main).toBeNull();
    expect(preload.companions.every((companion) => !companion.isVisible)).toBe(true);
    expect(getTransitionPreviewState(tracks, 1, durations).companions).toEqual([]);
  });

  it('mờ qua màu không cần clip kia, chỉ có lớp màu', () => {
    const dip = setTimelineTransition(sampleTracks(), 'a', { type: 'fade-black', duration: 1 });
    const state = getTransitionPreviewState(dip, 4, durations);

    expect(state.companions).toEqual([]);
    expect(state.dip).toEqual({ color: '#000000', opacity: 1 });
  });
});
