import { clampTransitionDuration, getMaximumTransitionDuration } from '@ag-go-video-editor/shared';
import {
  canSplitTimelineClip,
  getClipOffsetAtSourceTime,
  getClipSourceTimeAtOffset,
  getTimelineClipDuration,
  maximumClipSpeed,
  minimumClipSpeed,
  timelineComparisonEpsilon,
  trimTimelineClip,
  type TimelineClip,
  type TimelineClipKind,
  type TimelineClipTransition,
  type TimelineTextStyle,
  type TimelineTrimEdge,
} from './timeline';
import { getMaximumClipFade } from './timeline-audio';

export interface TimelineTrack {
  id: string;
  // Không ghi là track hình (video/ảnh/chữ); track âm thanh nằm dưới track chính như CapCut.
  kind?: 'audio';
  clips: TimelineClip[];
  muted: boolean;
}

export type TimelineDropTarget =
  | { kind: 'main'; index: number }
  | { kind: 'track'; trackId: string; start: number }
  | { kind: 'new-track'; start: number }
  | { kind: 'new-audio-track'; start: number };

export type TimelineCutSide = 'left' | 'right';

export interface TimelineClipLocation {
  track: TimelineTrack;
  trackIndex: number;
  clip: TimelineClip;
  clipIndex: number;
}

export interface TimelineCutTarget {
  clip: TimelineClip;
  trackIndex: number;
  sourceTime: number;
}

export type TimelineSegmentKind = TimelineClipKind | 'gap';

// Đoạn phát sau khi làm phẳng các track: mỗi khoảng thời gian chỉ hiện clip của track cao nhất.
export interface TimelinePlaybackSegment {
  id: string;
  kind: TimelineSegmentKind;
  mediaId: string | null;
  clipId: string | null;
  trackId: string | null;
  start: number;
  trimStart: number;
  trimEnd: number;
  speed?: number;
  muted: boolean;
  volume?: number;
  fadeIn?: number;
  fadeOut?: number;
}

export const mainTimelineTrackId = 'main';
// CapCut mặc định ảnh dài 5 giây, chữ dài 3 giây; ảnh không có thời gian nguồn nên kéo dài tối đa 1 giờ.
export const defaultImageClipDuration = 5;
export const defaultTextClipDuration = 3;
export const maximumImageClipDuration = 3600;

const overlapEpsilon = 0.000001;

export function createTimelineTracks(): TimelineTrack[] {
  return [{ id: mainTimelineTrackId, clips: [], muted: false }];
}

export function createTimelineClip(
  mediaId: string,
  kind: TimelineClipKind,
  duration: number | null,
): TimelineClip | null {
  const clipDuration = kind === 'image' ? defaultImageClipDuration : duration;

  if (clipDuration === null || !Number.isFinite(clipDuration) || clipDuration <= 0) {
    return null;
  }

  return {
    id: crypto.randomUUID(),
    mediaId,
    kind,
    start: 0,
    trimStart: 0,
    trimEnd: clipDuration,
  };
}

export const defaultTextStyle: TimelineTextStyle = {
  content: 'Nhập chữ',
  size: 10,
  color: '#FFFFFF',
  bold: true,
};

export function createTextClip(start: number): TimelineClip {
  return {
    id: crypto.randomUUID(),
    mediaId: '',
    kind: 'text',
    start: Math.max(0, start),
    trimStart: 0,
    trimEnd: defaultTextClipDuration,
    text: { ...defaultTextStyle },
  };
}

export function updateTimelineClip(
  tracks: readonly TimelineTrack[],
  clipId: string,
  changes: Pick<Partial<TimelineClip>, 'transform' | 'text' | 'volume' | 'fadeIn' | 'fadeOut'>,
): TimelineTrack[] {
  return tracks.map((track) => ({
    ...track,
    clips: track.clips.map((clip) => (clip.id === clipId ? { ...clip, ...changes } : clip)),
  }));
}

export function canChangeTimelineClipSpeed(clip: Pick<TimelineClip, 'kind'>): boolean {
  return clip.kind === 'video' || clip.kind === 'audio';
}

/*
 * Đổi tốc độ giữ nguyên đoạn nguồn, độ dài trên timeline đổi theo. Track chính tự dồn; track khác
 * mà clip dài ra đè lên clip sau thì đẩy các clip phía sau trên track đó lùi lại cùng một khoảng.
 */
export function setTimelineClipSpeed(
  tracks: readonly TimelineTrack[],
  clipId: string,
  requestedSpeed: number,
): TimelineTrack[] {
  const location = findTimelineClip(tracks, clipId);

  if (!location || !canChangeTimelineClipSpeed(location.clip) || !Number.isFinite(requestedSpeed)) {
    return [...tracks];
  }

  const speed = Math.min(maximumClipSpeed, Math.max(minimumClipSpeed, requestedSpeed));
  const { clip, track, trackIndex, clipIndex } = location;
  const resized: TimelineClip = { ...clip, speed: speed === 1 ? undefined : speed };
  const maximumFade = getMaximumClipFade(resized);
  const updatedClip: TimelineClip = {
    ...resized,
    ...(clip.fadeIn !== undefined ? { fadeIn: Math.min(clip.fadeIn, maximumFade) } : {}),
    ...(clip.fadeOut !== undefined ? { fadeOut: Math.min(clip.fadeOut, maximumFade) } : {}),
  };
  const nextClip = trackIndex === 0 ? undefined : track.clips[clipIndex + 1];
  const shift = nextClip ? Math.max(0, getTimelineClipEnd(updatedClip) - nextClip.start) : 0;
  const clips = track.clips.map((item, index) => {
    if (index === clipIndex) {
      return updatedClip;
    }

    return shift > 0 && index > clipIndex ? { ...item, start: item.start + shift } : item;
  });

  return normalizeTracks(
    tracks.map((item, index) => (index === trackIndex ? { ...item, clips } : item)),
  );
}

export function getTimelineClipEnd(clip: TimelineClip): number {
  return clip.start + getTimelineClipDuration(clip);
}

export function getTimelineTracksDuration(tracks: readonly TimelineTrack[]): number {
  return tracks.reduce(
    (duration, track) =>
      track.clips.reduce(
        (trackEnd, clip) => Math.max(trackEnd, getTimelineClipEnd(clip)),
        duration,
      ),
    0,
  );
}

export function getTimelineClipMediaDuration(
  clip: TimelineClip,
  mediaDuration: number | null,
): number {
  return clip.kind === 'video' || clip.kind === 'audio'
    ? (mediaDuration ?? clip.trimEnd)
    : maximumImageClipDuration;
}

export function isAudioTimelineTrack(track: TimelineTrack): boolean {
  return track.kind === 'audio';
}

export function findTimelineClip(
  tracks: readonly TimelineTrack[],
  clipId: string,
): TimelineClipLocation | null {
  for (let trackIndex = 0; trackIndex < tracks.length; trackIndex += 1) {
    const track = tracks[trackIndex];
    const clipIndex = track?.clips.findIndex((clip) => clip.id === clipId) ?? -1;
    const clip = track?.clips[clipIndex];

    if (track && clip) {
      return { track, trackIndex, clip, clipIndex };
    }
  }

  return null;
}

export function getAllTimelineClips(tracks: readonly TimelineTrack[]): TimelineClip[] {
  return tracks.flatMap((track) => track.clips);
}

function packMainTrackClips(clips: readonly TimelineClip[]): TimelineClip[] {
  let start = 0;

  return clips.map((clip) => {
    const packedClip = clip.start === start ? clip : { ...clip, start };
    start += getTimelineClipDuration(clip);
    return packedClip;
  });
}

function sortClipsByStart(clips: readonly TimelineClip[]): TimelineClip[] {
  return [...clips].sort((left, right) => left.start - right.start);
}

function withoutTransition(clip: TimelineClip): TimelineClip {
  if (!clip.transition) {
    return clip;
  }

  const rest = { ...clip };
  delete rest.transition;
  return rest;
}

/*
 * Chuyển cảnh chỉ nằm giữa hai clip liền nhau của track chính: clip cuối không có, độ dài kẹp lại khi
 * clip ngắn đi (cắt, đổi tốc độ, đổi chỗ), hai clip quá ngắn thì bỏ.
 */
function fitMainTrackTransitions(clips: readonly TimelineClip[]): TimelineClip[] {
  return clips.map((clip, index) => {
    const nextClip = clips[index + 1];

    if (!clip.transition) {
      return clip;
    }

    const duration = nextClip
      ? clampTransitionDuration(
          clip.transition.duration,
          getTimelineClipDuration(clip),
          getTimelineClipDuration(nextClip),
        )
      : null;

    if (duration === null) {
      return withoutTransition(clip);
    }

    return duration === clip.transition.duration
      ? clip
      : { ...clip, transition: { ...clip.transition, duration } };
  });
}

// Track chính luôn hút clip; track phủ rỗng thì bỏ đi và clip ở đó không mang chuyển cảnh.
function normalizeTracks(tracks: readonly TimelineTrack[]): TimelineTrack[] {
  return tracks.flatMap((track, trackIndex) => {
    if (trackIndex === 0) {
      return [{ ...track, clips: fitMainTrackTransitions(packMainTrackClips(track.clips)) }];
    }

    return track.clips.length > 0
      ? [{ ...track, clips: sortClipsByStart(track.clips).map(withoutTransition) }]
      : [];
  });
}

export function canPlaceTimelineClip(
  track: TimelineTrack,
  start: number,
  duration: number,
  ignoredClipId?: string,
): boolean {
  const end = start + duration;

  return track.clips.every(
    (clip) =>
      clip.id === ignoredClipId ||
      end <= clip.start + overlapEpsilon ||
      start >= getTimelineClipEnd(clip) - overlapEpsilon,
  );
}

function withClip(track: TimelineTrack, clip: TimelineClip): TimelineTrack {
  return { ...track, clips: sortClipsByStart([...track.clips, clip]) };
}

/*
 * Nhạc chỉ nằm trên track âm thanh; video/ảnh/chữ không vào track âm thanh. Chữ là lớp phủ: không xếp
 * vào track chính (sẽ đẩy video), thả vào đó thì tạo track mới.
 */
function getClipDropTarget(
  tracks: readonly TimelineTrack[],
  clip: TimelineClip,
  target: TimelineDropTarget,
): TimelineDropTarget {
  const targetTrack =
    target.kind === 'track' ? tracks.find((track) => track.id === target.trackId) : undefined;
  const start = target.kind === 'main' ? clip.start : target.start;

  if (clip.kind === 'audio') {
    return targetTrack && isAudioTimelineTrack(targetTrack)
      ? target
      : { kind: 'new-audio-track', start };
  }

  if (target.kind === 'new-audio-track' || (targetTrack && isAudioTimelineTrack(targetTrack))) {
    return { kind: 'new-track', start };
  }

  return target.kind === 'main' && clip.kind === 'text' ? { kind: 'new-track', start } : target;
}

export function addTimelineClip(
  tracks: readonly TimelineTrack[],
  clip: TimelineClip,
  requestedTarget: TimelineDropTarget,
  newTrackId: string,
): TimelineTrack[] {
  const [mainTrack, ...overlayTracks] = tracks;

  if (!mainTrack) {
    return [...tracks];
  }

  const target = getClipDropTarget(tracks, clip, requestedTarget);

  if (target.kind === 'main') {
    const index = Math.min(Math.max(0, target.index), mainTrack.clips.length);
    const clips = [...mainTrack.clips.slice(0, index), clip, ...mainTrack.clips.slice(index)];
    return normalizeTracks([{ ...mainTrack, clips }, ...overlayTracks]);
  }

  const start = Math.max(0, target.start);
  const placedClip = { ...clip, start };
  const newTrack: TimelineTrack =
    clip.kind === 'audio'
      ? { id: newTrackId, kind: 'audio', clips: [placedClip], muted: false }
      : { id: newTrackId, clips: [placedClip], muted: false };

  if (target.kind === 'new-track' || target.kind === 'new-audio-track') {
    return normalizeTracks([...tracks, newTrack]);
  }

  const trackIndex = tracks.findIndex((track) => track.id === target.trackId);
  const track = tracks[trackIndex];

  if (!track || trackIndex === 0) {
    return normalizeTracks([...tracks, newTrack]);
  }

  // Chỗ thả đã có clip thì như CapCut: chèn track mới ngay phía trên track đó.
  if (!canPlaceTimelineClip(track, start, getTimelineClipDuration(clip))) {
    return normalizeTracks([
      ...tracks.slice(0, trackIndex + 1),
      newTrack,
      ...tracks.slice(trackIndex + 1),
    ]);
  }

  return normalizeTracks(
    tracks.map((item, index) => (index === trackIndex ? withClip(item, placedClip) : item)),
  );
}

export function moveTimelineClip(
  tracks: readonly TimelineTrack[],
  clipId: string,
  target: TimelineDropTarget,
  newTrackId: string,
): TimelineTrack[] | null {
  const location = findTimelineClip(tracks, clipId);

  if (!location) {
    return null;
  }

  // Giữ track nguồn (dù rỗng) tới khi chèn xong để target.trackId vẫn tìm được.
  const tracksWithoutClip = tracks.map((track, index) =>
    index === location.trackIndex
      ? { ...track, clips: track.clips.filter((clip) => clip.id !== clipId) }
      : track,
  );
  const packedTracks = tracksWithoutClip.map((track, index) =>
    index === 0 ? { ...track, clips: packMainTrackClips(track.clips) } : track,
  );

  return addTimelineClip(packedTracks, location.clip, target, newTrackId);
}

function replaceTimelineClip(
  tracks: readonly TimelineTrack[],
  location: TimelineClipLocation,
  clips: TimelineClip[],
): TimelineTrack[] {
  return tracks.map((track, index) =>
    index === location.trackIndex
      ? {
          ...track,
          clips: [
            ...track.clips.slice(0, location.clipIndex),
            ...clips,
            ...track.clips.slice(location.clipIndex + 1),
          ],
        }
      : track,
  );
}

/*
 * Ảnh và chữ không có thời gian nguồn nên kéo mép trái ra trước điểm đầu được: dời cả đoạn nguồn để
 * trimStart không âm.
 */
function extendClipSourceBefore(
  clip: TimelineClip,
  requestedSourceTime: number,
  maximumSourceTime: number,
): TimelineClip {
  if ((clip.kind !== 'image' && clip.kind !== 'text') || requestedSourceTime >= 0) {
    return clip;
  }

  const extension = Math.min(-requestedSourceTime, Math.max(0, maximumSourceTime - clip.trimEnd));
  return {
    ...clip,
    trimStart: clip.trimStart + extension,
    trimEnd: clip.trimEnd + extension,
  };
}

/*
 * Kéo mép trái trên track chính chưa dồn clip ngay (mép phải đứng yên như CapCut); dồn khi thả chuột.
 * tracks là timeline lúc bắt đầu kéo, requestedSourceTime tính theo clip lúc đó.
 */
export function trimTimelineTrackClip(
  tracks: readonly TimelineTrack[],
  clipId: string,
  edge: TimelineTrimEdge,
  requestedSourceTime: number,
  mediaDuration: number,
): TimelineTrack[] {
  const location = findTimelineClip(tracks, clipId);

  if (!location) {
    return [...tracks];
  }

  const { clip, track, trackIndex, clipIndex } = location;
  const isMainTrack = trackIndex === 0;
  let requested = requestedSourceTime;

  if (edge === 'start' && !isMainTrack) {
    const previousClip = track.clips[clipIndex - 1];
    const earliestStart = previousClip ? getTimelineClipEnd(previousClip) : 0;
    requested = Math.max(requested, getClipSourceTimeAtOffset(clip, earliestStart - clip.start));
  } else if (edge === 'end' && !isMainTrack) {
    const nextClip = track.clips[clipIndex + 1];

    if (nextClip) {
      requested = Math.min(requested, getClipSourceTimeAtOffset(clip, nextClip.start - clip.start));
    }
  }

  const sourceClip =
    edge === 'start' ? extendClipSourceBefore(clip, requested, mediaDuration) : clip;
  const trimmedClip = trimTimelineClip(
    sourceClip,
    edge,
    requested + (sourceClip.trimStart - clip.trimStart),
    mediaDuration,
  );

  if (trimmedClip === clip) {
    return [...tracks];
  }

  if (edge === 'end') {
    const nextTracks = replaceTimelineClip(tracks, location, [trimmedClip]);

    return isMainTrack
      ? nextTracks.map((item, index) =>
          index === 0 ? { ...item, clips: packMainTrackClips(item.clips) } : item,
        )
      : nextTracks;
  }

  const start = clip.start + getClipOffsetAtSourceTime(sourceClip, trimmedClip.trimStart);
  // Track chính nới quá mốc 0 thì mép trái đứng ở 0, các clip phía sau lùi ra nhường chỗ.
  const overflow = Math.max(0, -start);
  const nextTracks = replaceTimelineClip(tracks, location, [
    { ...trimmedClip, start: start + overflow },
  ]);

  return overflow > 0
    ? nextTracks.map((item, index) =>
        index === 0
          ? {
              ...item,
              clips: item.clips.map((other, otherIndex) =>
                otherIndex > clipIndex ? { ...other, start: other.start + overflow } : other,
              ),
            }
          : item,
      )
    : nextTracks;
}

export function finishTimelineTrim(tracks: readonly TimelineTrack[]): TimelineTrack[] {
  return normalizeTracks(tracks);
}

export function splitTimelineTrackClip(
  tracks: readonly TimelineTrack[],
  clipId: string,
  sourceTime: number,
  leftClipId: string,
  rightClipId: string,
): TimelineTrack[] | null {
  const location = findTimelineClip(tracks, clipId);

  if (!location || !canSplitTimelineClip(location.clip, sourceTime)) {
    return null;
  }

  const { clip } = location;
  // Fade in thuộc đầu clip, fade out thuộc cuối clip nên mỗi nửa chỉ giữ một bên.
  // Chuyển cảnh nằm ở cuối clip nên thuộc nửa phải; giữa hai nửa không có chuyển cảnh.
  const leftClip: TimelineClip = {
    ...withoutTransition(clip),
    id: leftClipId,
    trimEnd: sourceTime,
    fadeOut: undefined,
  };
  const rightClip: TimelineClip = {
    ...clip,
    id: rightClipId,
    trimStart: sourceTime,
    start: clip.start + getClipOffsetAtSourceTime(clip, sourceTime),
    fadeIn: undefined,
  };

  return normalizeTracks(replaceTimelineClip(tracks, location, [leftClip, rightClip]));
}

export function removeTimelineClipSide(
  tracks: readonly TimelineTrack[],
  clipId: string,
  side: TimelineCutSide,
  sourceTime: number,
): TimelineTrack[] | null {
  const location = findTimelineClip(tracks, clipId);

  if (!location || !canSplitTimelineClip(location.clip, sourceTime)) {
    return null;
  }

  const { clip } = location;
  const trimmedClip: TimelineClip =
    side === 'left'
      ? {
          ...clip,
          trimStart: sourceTime,
          start: clip.start + getClipOffsetAtSourceTime(clip, sourceTime),
        }
      : { ...clip, trimEnd: sourceTime };

  return normalizeTracks(replaceTimelineClip(tracks, location, [trimmedClip]));
}

export function deleteTimelineTrackClip(
  tracks: readonly TimelineTrack[],
  clipId: string,
): TimelineTrack[] {
  const location = findTimelineClip(tracks, clipId);
  return location ? normalizeTracks(replaceTimelineClip(tracks, location, [])) : [...tracks];
}

// Điểm nối giữa hai clip liền nhau trên track chính; chuyển cảnh lưu ở clip bên trái.
export interface TimelineTransitionJoint {
  leftClipId: string;
  rightClipId: string;
  time: number;
  transition: TimelineClipTransition | null;
  maximumDuration: number;
}

export function getTimelineTransitionJoints(
  tracks: readonly TimelineTrack[],
): TimelineTransitionJoint[] {
  const clips = tracks[0]?.clips ?? [];

  return clips.slice(0, -1).flatMap((clip, index) => {
    const nextClip = clips[index + 1];

    return nextClip
      ? [
          {
            leftClipId: clip.id,
            rightClipId: nextClip.id,
            time: getTimelineClipEnd(clip),
            transition: clip.transition ?? null,
            maximumDuration: getMaximumTransitionDuration(
              getTimelineClipDuration(clip),
              getTimelineClipDuration(nextClip),
            ),
          },
        ]
      : [];
  });
}

// null là gỡ chuyển cảnh; clip không phải clip trái của một điểm nối trên track chính thì bỏ qua.
export function setTimelineTransition(
  tracks: readonly TimelineTrack[],
  leftClipId: string,
  transition: TimelineClipTransition | null,
): TimelineTrack[] {
  const [mainTrack, ...overlayTracks] = tracks;
  const index = mainTrack?.clips.findIndex((clip) => clip.id === leftClipId) ?? -1;

  if (!mainTrack || index < 0 || index >= mainTrack.clips.length - 1) {
    return [...tracks];
  }

  const clips = mainTrack.clips.map((clip, clipIndex) =>
    clipIndex !== index ? clip : transition ? { ...clip, transition } : withoutTransition(clip),
  );

  return normalizeTracks([{ ...mainTrack, clips }, ...overlayTracks]);
}

export function applyTimelineTransitionToAll(
  tracks: readonly TimelineTrack[],
  transition: TimelineClipTransition,
): TimelineTrack[] {
  const [mainTrack, ...overlayTracks] = tracks;

  if (!mainTrack) {
    return [...tracks];
  }

  const clips = mainTrack.clips.map((clip, index) =>
    index < mainTrack.clips.length - 1 ? { ...clip, transition } : clip,
  );

  return normalizeTracks([{ ...mainTrack, clips }, ...overlayTracks]);
}

export function toggleTimelineTrackMute(
  tracks: readonly TimelineTrack[],
  trackId: string,
): TimelineTrack[] {
  return tracks.map((track) => (track.id === trackId ? { ...track, muted: !track.muted } : track));
}

function isTimeInsideClip(clip: TimelineClip, time: number): boolean {
  return clip.start <= time + timelineComparisonEpsilon && time < getTimelineClipEnd(clip);
}

function findClipAtTime(track: TimelineTrack | undefined, time: number): TimelineClip | null {
  return track?.clips.find((clip) => isTimeInsideClip(clip, time)) ?? null;
}

// Ưu tiên clip đang chọn nếu nằm dưới playhead, sau đó tới track chính rồi track cao nhất (như CapCut).
export function getTimelineCutTarget(
  tracks: readonly TimelineTrack[],
  time: number,
  selectedClipId: string | null,
): TimelineCutTarget | null {
  const selected = selectedClipId ? findTimelineClip(tracks, selectedClipId) : null;
  const searchOrder = [
    0,
    ...tracks
      .map((_, index) => index)
      .slice(1)
      .reverse(),
  ];
  const candidate =
    selected && isTimeInsideClip(selected.clip, time)
      ? { clip: selected.clip, trackIndex: selected.trackIndex }
      : searchOrder
          .map((trackIndex) => ({ clip: findClipAtTime(tracks[trackIndex], time), trackIndex }))
          .find((item): item is { clip: TimelineClip; trackIndex: number } => item.clip !== null);

  if (!candidate) {
    return null;
  }

  const sourceTime = getClipSourceTimeAtOffset(candidate.clip, time - candidate.clip.start);

  return canSplitTimelineClip(candidate.clip, sourceTime)
    ? { clip: candidate.clip, trackIndex: candidate.trackIndex, sourceTime }
    : null;
}

// Kéo mép phải trên track chính thì các clip phía sau dồn theo nên không dùng làm mốc hút.
export function getTimelineTrimSnapTargets(
  tracks: readonly TimelineTrack[],
  clipId: string,
  edge: TimelineTrimEdge,
  playheadTime: number,
): number[] {
  const location = findTimelineClip(tracks, clipId);

  if (!location) {
    return [];
  }

  const movesWithEdge = (clip: TimelineClip, trackIndex: number) =>
    edge === 'end' &&
    trackIndex === 0 &&
    location.trackIndex === 0 &&
    clip.start > location.clip.start;
  const edges = tracks.flatMap((track, trackIndex) =>
    track.clips
      .filter((clip) => clip.id !== clipId && !movesWithEdge(clip, trackIndex))
      .flatMap((clip) => [clip.start, getTimelineClipEnd(clip)]),
  );

  return [playheadTime, 0, ...edges];
}

export function getTimelineMoveSnapTargets(
  tracks: readonly TimelineTrack[],
  ignoredClipId: string | null,
  playheadTime: number,
): number[] {
  const edges = getAllTimelineClips(tracks)
    .filter((clip) => clip.id !== ignoredClipId)
    .flatMap((clip) => [clip.start, getTimelineClipEnd(clip)]);

  return [playheadTime, 0, ...edges];
}

// Bộ phát chính chỉ phát track chính (kèm khoảng trống tới hết timeline); lớp phủ và chữ hiển thị riêng.
export function getMainTrackPlaybackSegments(
  tracks: readonly TimelineTrack[],
): TimelinePlaybackSegment[] {
  const mainTrack = tracks[0];
  const duration = getTimelineTracksDuration(tracks);
  const segments: TimelinePlaybackSegment[] = (mainTrack?.clips ?? []).map((clip) => ({
    id: `${clip.id}@${clip.start}`,
    kind: clip.kind === 'image' ? 'image' : 'video',
    mediaId: clip.mediaId,
    clipId: clip.id,
    trackId: mainTrack?.id ?? null,
    start: clip.start,
    trimStart: clip.trimStart,
    trimEnd: clip.trimEnd,
    speed: clip.speed,
    muted: mainTrack?.muted ?? false,
    volume: clip.volume,
    fadeIn: clip.fadeIn,
    fadeOut: clip.fadeOut,
  }));
  const mainEnd = segments.reduce(
    (end, segment) => Math.max(end, segment.start + getTimelineClipDuration(segment)),
    0,
  );

  if (duration - mainEnd > overlapEpsilon) {
    segments.push({
      id: `gap@${mainEnd}`,
      kind: 'gap',
      mediaId: null,
      clipId: null,
      trackId: null,
      start: mainEnd,
      trimStart: 0,
      trimEnd: duration - mainEnd,
      muted: true,
    });
  }

  return segments;
}

// Bật/tắt tiếng không làm đổi cấu trúc phát nên không cần dừng phát.
export function areTimelineSegmentsEquivalent(
  left: readonly TimelinePlaybackSegment[],
  right: readonly TimelinePlaybackSegment[],
): boolean {
  return (
    left.length === right.length &&
    left.every((segment, index) => {
      const other = right[index];

      return (
        other !== undefined &&
        segment.id === other.id &&
        segment.mediaId === other.mediaId &&
        segment.trimStart === other.trimStart &&
        segment.trimEnd === other.trimEnd &&
        segment.speed === other.speed
      );
    })
  );
}
