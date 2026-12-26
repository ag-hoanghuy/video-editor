import { getTimelineClipDuration, snapTimelineTime, type TimelineClip } from './timeline';
import {
  canPlaceTimelineClip,
  isAudioTimelineTrack,
  type TimelineDropTarget,
  type TimelineTrack,
} from './timeline-tracks';

export interface TimelineLaneBounds {
  trackId: string;
  top: number;
  bottom: number;
}

export interface TimelineDragSubject {
  // null khi kéo media mới từ thư viện.
  clipId: string | null;
  duration: number;
  // Khoảng cách (giây) từ mép trái clip tới chỗ chuột nắm, để clip không nhảy khi bắt đầu kéo.
  grabOffset: number;
  // Nhạc chỉ vào track âm thanh; video/ảnh/chữ không vào track âm thanh.
  isAudio: boolean;
}

export type TimelineDropPreview =
  | { kind: 'main'; index: number; time: number }
  | { kind: 'track'; trackId: string; start: number; duration: number; createsTrack: boolean }
  | { kind: 'new-track'; start: number; duration: number }
  | { kind: 'new-audio-track'; start: number; duration: number };

export interface ResolveTimelineDropOptions {
  tracks: readonly TimelineTrack[];
  lanes: readonly TimelineLaneBounds[];
  newTrackZoneBottom: number;
  pointerTime: number;
  pointerY: number;
  subject: TimelineDragSubject;
  snapTargets: readonly number[];
  snapThresholdSeconds: number;
}

// Hút cả mép trái lẫn mép phải của clip, chọn mép nào gần mốc hơn.
export function snapTimelineClipStart(
  start: number,
  duration: number,
  targets: readonly number[],
  thresholdSeconds: number,
): number {
  const startShift = snapTimelineTime(start, targets, thresholdSeconds) - start;
  const endShift =
    snapTimelineTime(start + duration, targets, thresholdSeconds) - (start + duration);

  if (startShift === 0 || endShift === 0) {
    return start + startShift + endShift;
  }

  return start + (Math.abs(startShift) <= Math.abs(endShift) ? startShift : endShift);
}

function findLane(
  lanes: readonly TimelineLaneBounds[],
  pointerY: number,
): TimelineLaneBounds | null {
  const hit = lanes.find((lane) => pointerY >= lane.top && pointerY <= lane.bottom);

  if (hit) {
    return hit;
  }

  let nearest: TimelineLaneBounds | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;

  for (const lane of lanes) {
    const distance = Math.min(Math.abs(pointerY - lane.top), Math.abs(pointerY - lane.bottom));

    if (distance < nearestDistance) {
      nearest = lane;
      nearestDistance = distance;
    }
  }

  return nearest;
}

// Track chính không cắt clip đang có: mốc nằm ở nửa đầu clip thì chèn trước, nửa sau thì chèn sau.
export function getMainTrackInsertion(
  track: TimelineTrack,
  pointerTime: number,
): { index: number; time: number } {
  let index = 0;
  let time = 0;

  for (const clip of track.clips) {
    const duration = getTimelineClipDuration(clip);

    if (time + duration / 2 > pointerTime) {
      break;
    }

    index += 1;
    time += duration;
  }

  return { index, time };
}

// Đổi thứ tự trong track chính: tính theo mép clip đang kéo chứ không theo con trỏ, để nắm gần
// đầu hay cuối clip rồi nhích nhẹ cũng không nhảy chỗ. Chỉ qua clip bên cạnh khi mép vượt nửa clip đó.
function getMainTrackReorder(
  track: TimelineTrack,
  draggedClip: TimelineClip,
  draggedStart: number,
): { index: number; time: number } {
  const draggedEnd = draggedStart + getTimelineClipDuration(draggedClip);
  let index = 0;
  let time = 0;

  for (const clip of track.clips) {
    if (clip.id === draggedClip.id) {
      continue;
    }

    const duration = getTimelineClipDuration(clip);
    const middle = clip.start + duration / 2;
    const isBeforeDragged =
      clip.start < draggedClip.start ? middle <= draggedStart : middle < draggedEnd;

    if (!isBeforeDragged) {
      break;
    }

    index += 1;
    // Clip gốc vẫn hiện tại chỗ cũ khi kéo, nên vạch chèn nằm ở mép clip đang thấy trên màn hình.
    time = clip.start + duration;
  }

  return { index, time };
}

// Bấm media trong thư viện: hình vào track chính, nhạc vào track âm thanh còn chỗ tại playhead.
export function getMediaInsertion(
  tracks: readonly TimelineTrack[],
  playheadTime: number,
  subject: { duration: number; isAudio: boolean },
): { target: TimelineDropTarget; time: number } | null {
  if (subject.isAudio) {
    const freeTrack = tracks.find(
      (track) =>
        isAudioTimelineTrack(track) && canPlaceTimelineClip(track, playheadTime, subject.duration),
    );

    return {
      target: freeTrack
        ? { kind: 'track', trackId: freeTrack.id, start: playheadTime }
        : { kind: 'new-audio-track', start: playheadTime },
      time: playheadTime,
    };
  }

  const mainTrack = tracks[0];

  if (!mainTrack) {
    return null;
  }

  const { index, time } = getMainTrackInsertion(mainTrack, playheadTime);
  return { target: { kind: 'main', index }, time };
}

export function resolveTimelineDrop(
  options: ResolveTimelineDropOptions,
): TimelineDropPreview | null {
  const { tracks, subject } = options;
  const start = snapTimelineClipStart(
    Math.max(0, options.pointerTime - subject.grabOffset),
    subject.duration,
    options.snapTargets,
    options.snapThresholdSeconds,
  );

  const lane = findLane(options.lanes, options.pointerY);
  const laneTrackIndex = lane ? tracks.findIndex((track) => track.id === lane.trackId) : -1;
  const laneTrack = tracks[laneTrackIndex];
  const isAudioLane = laneTrack !== undefined && isAudioTimelineTrack(laneTrack);

  // Nhạc thả ngoài track âm thanh thì tạo track âm thanh mới dưới track chính.
  if (subject.isAudio && (!isAudioLane || options.pointerY <= options.newTrackZoneBottom)) {
    return { kind: 'new-audio-track', start: Math.max(0, start), duration: subject.duration };
  }

  if (options.pointerY <= options.newTrackZoneBottom) {
    return { kind: 'new-track', start: Math.max(0, start), duration: subject.duration };
  }

  // Video/ảnh/chữ rơi xuống vùng track âm thanh thì coi như thả vào track chính ngay phía trên.
  const trackIndex = isAudioLane && !subject.isAudio ? 0 : laneTrackIndex;
  const track = tracks[trackIndex];

  if (!track) {
    return null;
  }

  if (trackIndex === 0) {
    const draggedClip = track.clips.find((clip) => clip.id === subject.clipId);
    const insertion = draggedClip
      ? getMainTrackReorder(track, draggedClip, options.pointerTime - subject.grabOffset)
      : getMainTrackInsertion(track, options.pointerTime);

    return { kind: 'main', ...insertion };
  }

  const placedStart = Math.max(0, start);

  return {
    kind: 'track',
    trackId: track.id,
    start: placedStart,
    duration: subject.duration,
    createsTrack: !canPlaceTimelineClip(
      track,
      placedStart,
      subject.duration,
      subject.clipId ?? undefined,
    ),
  };
}

export function toTimelineDropTarget(preview: TimelineDropPreview): TimelineDropTarget {
  if (preview.kind === 'main') {
    return { kind: 'main', index: preview.index };
  }

  if (preview.kind === 'track') {
    return { kind: 'track', trackId: preview.trackId, start: preview.start };
  }

  return { kind: preview.kind, start: preview.start };
}
