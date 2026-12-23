import type { ProjectClipTransition, ProjectTextStyle } from '@ag-go-video-editor/shared';

export type TimelineClipKind = 'video' | 'image' | 'text' | 'audio';

// Quy ước giống CapCut: x, y chuẩn hóa -1..1 quanh tâm khung (y dương là lên trên), scale 1 = vừa khung.
export interface TimelineClipTransform {
  scale: number;
  x: number;
  y: number;
  // Độ, dương là quay theo chiều kim đồng hồ như CapCut; thiếu là 0.
  rotation?: number;
  flipX?: boolean;
  flipY?: boolean;
  // 0..1, thiếu là 1 (đục hoàn toàn).
  opacity?: number;
}

// Kiểu chữ trên timeline trùng kiểu lưu trong dự án (font, định dạng, viền, nền, bóng).
export type TimelineTextStyle = ProjectTextStyle;

// Dải nguồn dùng chung cho clip trên track và cho đoạn phát đã làm phẳng.
export interface TimelineSourceRange {
  id: string;
  mediaId: string | null;
  trimStart: number;
  trimEnd: number;
  // Hệ số tốc độ (2 = nhanh gấp đôi, clip ngắn còn nửa); thiếu là 1. trimStart/trimEnd vẫn tính theo nguồn.
  speed?: number;
}

export interface TimelineClip extends TimelineSourceRange {
  // Clip chữ không gắn media nên để chuỗi rỗng.
  mediaId: string;
  kind: TimelineClipKind;
  // Vị trí bắt đầu trên timeline (giây); track chính luôn xếp liền nhau từ 0.
  start: number;
  transform?: TimelineClipTransform;
  text?: TimelineTextStyle;
  // Âm lượng 0..1 (thiếu là 1) và độ dài fade (giây, thiếu là 0) cho clip có tiếng.
  volume?: number;
  fadeIn?: number;
  fadeOut?: number;
  // Chuyển cảnh sang clip liền sau; chỉ có trên track chính.
  transition?: TimelineClipTransition;
}

export type TimelineClipTransition = ProjectClipTransition;

export const identityClipTransform: TimelineClipTransform = { scale: 1, x: 0, y: 0 };

export interface TimelinePosition<T extends TimelineSourceRange = TimelineSourceRange> {
  clip: T;
  clipIndex: number;
  clipStart: number;
  clipEnd: number;
  localOffset: number;
  sourceTime: number;
}

export type TimelineTrimEdge = 'start' | 'end';

export interface TimelineZoomRange {
  minimum: number;
  maximum: number;
}

export const minimumTimelineClipDuration = 0.1;
export const minimumTimelineClipGrabPixels = 16;
export const minimumClipSpeed = 0.1;
export const maximumClipSpeed = 10;
export const maximumTimelinePixelsPerSecond = 240;
// Khoảng trống cuối nội dung để còn chỗ thả clip mới khi timeline vừa khung.
export const timelineEndPaddingPixels = 120;

const defaultTimelinePixelsPerSecond = 20;
const minimumTimelinePixelsPerSecond = 0.01;
const minimumRulerLabelSpacing = 84;
const rulerIntervals = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200];
const sourceTimeEpsilon = 0.001;
export const timelineComparisonEpsilon = 0.000000001;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

export function clampTimelineTime(time: number, timelineDuration: number): number {
  if (!Number.isFinite(time) || !Number.isFinite(timelineDuration) || timelineDuration <= 0) {
    return 0;
  }

  return clamp(time, 0, timelineDuration);
}

export function getTimelineClipSpeed(clip: Pick<TimelineSourceRange, 'speed'>): number {
  const speed = clip.speed ?? 1;
  return Number.isFinite(speed) ? clamp(speed, minimumClipSpeed, maximumClipSpeed) : 1;
}

type TimelineSourceSpan = Pick<TimelineSourceRange, 'trimStart' | 'trimEnd' | 'speed'>;

// Độ dài trên timeline: đoạn nguồn chia cho tốc độ.
export function getTimelineClipDuration(clip: TimelineSourceSpan): number {
  return Math.max(0, clip.trimEnd - clip.trimStart) / getTimelineClipSpeed(clip);
}

// Đổi khoảng cách tính từ đầu clip trên timeline sang thời điểm của nguồn và ngược lại.
export function getClipSourceTimeAtOffset(clip: TimelineSourceSpan, offset: number): number {
  return clip.trimStart + offset * getTimelineClipSpeed(clip);
}

export function getClipOffsetAtSourceTime(clip: TimelineSourceSpan, sourceTime: number): number {
  return (sourceTime - clip.trimStart) / getTimelineClipSpeed(clip);
}

export function getTimelineDuration(clips: readonly TimelineSourceRange[]): number {
  return clips.reduce((duration, clip) => duration + getTimelineClipDuration(clip), 0);
}

export function getTimelineSecondsFromPixelDelta(deltaX: number, pixelsPerSecond: number): number {
  return Number.isFinite(deltaX) && pixelsPerSecond > 0 ? deltaX / pixelsPerSecond : 0;
}

export function getTimelineFitPixelsPerSecond(duration: number, availableWidth: number): number {
  const usableWidth = availableWidth - timelineEndPaddingPixels;

  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(usableWidth)) {
    return defaultTimelinePixelsPerSecond;
  }

  if (usableWidth <= 0) {
    return minimumTimelinePixelsPerSecond;
  }

  return clamp(
    usableWidth / duration,
    minimumTimelinePixelsPerSecond,
    maximumTimelinePixelsPerSecond,
  );
}

// Cho thu nhỏ quá mức vừa khung một chút như CapCut, nhưng không thu vô hạn.
export function getTimelineZoomRange(fitPixelsPerSecond: number): TimelineZoomRange {
  const minimum = clamp(
    fitPixelsPerSecond / 2,
    minimumTimelinePixelsPerSecond,
    maximumTimelinePixelsPerSecond,
  );

  return { minimum, maximum: maximumTimelinePixelsPerSecond };
}

export function clampTimelinePixelsPerSecond(
  pixelsPerSecond: number,
  range: TimelineZoomRange,
): number {
  return Number.isFinite(pixelsPerSecond)
    ? clamp(pixelsPerSecond, range.minimum, range.maximum)
    : range.minimum;
}

export function snapTimelineTime(
  time: number,
  targets: readonly number[],
  thresholdSeconds: number,
): number {
  let snappedTime = time;
  let closestDistance = thresholdSeconds;

  for (const target of targets) {
    const distance = Math.abs(target - time);

    if (distance <= closestDistance) {
      snappedTime = target;
      closestDistance = distance;
    }
  }

  return snappedTime;
}

export function trimTimelineClip<T extends TimelineSourceRange>(
  clip: T,
  edge: TimelineTrimEdge,
  requestedSourceTime: number,
  mediaDuration: number,
): T {
  if (
    !Number.isFinite(requestedSourceTime) ||
    !Number.isFinite(mediaDuration) ||
    mediaDuration <= 0
  ) {
    return clip;
  }

  // Độ dài tối thiểu tính trên timeline nên đổi sang nguồn theo tốc độ.
  const minimumSourceDuration = minimumTimelineClipDuration * getTimelineClipSpeed(clip);

  if (edge === 'start') {
    const maximumTrimStart = Math.min(
      clip.trimEnd - minimumSourceDuration,
      mediaDuration - minimumSourceDuration,
    );

    if (maximumTrimStart < 0) {
      return clip;
    }

    const trimStart = clamp(requestedSourceTime, 0, maximumTrimStart);
    return trimStart === clip.trimStart ? clip : { ...clip, trimStart };
  }

  const minimumTrimEnd = clip.trimStart + minimumSourceDuration;

  if (minimumTrimEnd > mediaDuration) {
    return clip;
  }

  const trimEnd = clamp(requestedSourceTime, minimumTrimEnd, mediaDuration);
  return trimEnd === clip.trimEnd ? clip : { ...clip, trimEnd };
}

export function canSplitTimelineClip(clip: TimelineSourceRange, sourceTime: number): boolean {
  if (!Number.isFinite(sourceTime)) {
    return false;
  }

  const leftDuration = getClipOffsetAtSourceTime(clip, sourceTime);
  const rightDuration = getTimelineClipDuration(clip) - leftDuration;

  return (
    leftDuration + timelineComparisonEpsilon >= minimumTimelineClipDuration &&
    rightDuration + timelineComparisonEpsilon >= minimumTimelineClipDuration
  );
}

export function getTimelinePositionAtTime<T extends TimelineSourceRange>(
  clips: readonly T[],
  globalTime: number,
  mediaDurations?: ReadonlyMap<string, number | null>,
): TimelinePosition<T> | null {
  const timelineDuration = getTimelineDuration(clips);

  if (timelineDuration <= 0) {
    return null;
  }

  const safeGlobalTime = clampTimelineTime(globalTime, timelineDuration);
  let clipStart = 0;
  let lastPosition: TimelinePosition<T> | null = null;

  for (let clipIndex = 0; clipIndex < clips.length; clipIndex += 1) {
    const clip = clips[clipIndex];

    if (!clip) {
      continue;
    }

    const clipDuration = getTimelineClipDuration(clip);

    if (clipDuration <= 0) {
      continue;
    }

    const clipEnd = clipStart + clipDuration;
    const localOffset = clamp(safeGlobalTime - clipStart, 0, clipDuration);
    const mediaDuration = clip.mediaId === null ? undefined : mediaDurations?.get(clip.mediaId);
    const sourceLimit =
      mediaDuration !== null &&
      mediaDuration !== undefined &&
      Number.isFinite(mediaDuration) &&
      mediaDuration > 0
        ? Math.min(clip.trimEnd, mediaDuration)
        : clip.trimEnd;
    const sourceRange = Math.max(0, sourceLimit - clip.trimStart);
    const epsilon = Math.min(sourceTimeEpsilon, sourceRange / 2);
    const maximumSourceTime = Math.max(clip.trimStart, sourceLimit - epsilon);
    const sourceTime = clamp(
      getClipSourceTimeAtOffset(clip, localOffset),
      clip.trimStart,
      maximumSourceTime,
    );
    const position = {
      clip,
      clipIndex,
      clipStart,
      clipEnd,
      localOffset,
      sourceTime,
    };

    if (safeGlobalTime < clipEnd) {
      return position;
    }

    lastPosition = position;
    clipStart = clipEnd;
  }

  return lastPosition;
}

export function getTimelineTimeFromContentX(
  contentX: number,
  timelineDuration: number,
  pixelsPerSecond: number,
): number {
  if (!Number.isFinite(contentX) || pixelsPerSecond <= 0) {
    return 0;
  }

  return clampTimelineTime(contentX / pixelsPerSecond, timelineDuration);
}

export function getTimelineContentXFromTime(
  time: number,
  timelineDuration: number,
  pixelsPerSecond: number,
): number {
  return clampTimelineTime(time, timelineDuration) * pixelsPerSecond;
}

export function formatTimelineTime(time: number): string {
  const totalCentiseconds = Math.max(0, Math.round((Number.isFinite(time) ? time : 0) * 100));
  const centiseconds = totalCentiseconds % 100;
  const totalSeconds = Math.floor(totalCentiseconds / 100);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  const secondText = `${String(seconds).padStart(2, '0')}.${String(centiseconds).padStart(2, '0')}`;

  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${secondText}`;
  }

  return `${String(minutes).padStart(2, '0')}:${secondText}`;
}

export function getTimelineClipStart(
  clips: readonly TimelineSourceRange[],
  clipIndex: number,
): number {
  return clips
    .slice(0, Math.max(0, clipIndex))
    .reduce((start, clip) => start + getTimelineClipDuration(clip), 0);
}

export function getTimelineClipWidth(clip: TimelineSourceRange, pixelsPerSecond: number): number {
  return getTimelineClipDuration(clip) * pixelsPerSecond;
}

/*
 * Clip quá hẹp thì nới vùng nắm ra hai bên cho đủ bề rộng tối thiểu; trả về phần nới mỗi bên (px).
 */
export function getTimelineClipGrabInset(clipWidth: number): number {
  return Math.max(0, (minimumTimelineClipGrabPixels - clipWidth) / 2);
}

export function getTimelineRulerInterval(pixelsPerSecond: number): number {
  return (
    rulerIntervals.find((interval) => interval * pixelsPerSecond >= minimumRulerLabelSpacing) ??
    rulerIntervals.at(-1) ??
    1
  );
}

export function getTimelineRulerMarks(endTime: number, interval: number): number[] {
  if (!Number.isFinite(endTime) || endTime <= 0 || interval <= 0) {
    return [0];
  }

  const markCount = Math.floor(endTime / interval + timelineComparisonEpsilon) + 1;
  return Array.from({ length: markCount }, (_, index) => index * interval);
}

export function formatTimelineRulerLabel(time: number, interval: number): string {
  const totalSeconds = Math.floor(time + timelineComparisonEpsilon);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const minuteLabel = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const label = hours > 0 ? `${String(hours).padStart(2, '0')}:${minuteLabel}` : minuteLabel;

  if (interval >= 1) {
    return label;
  }

  const tenths = Math.round((time - totalSeconds) * 10) % 10;
  return `${label}.${tenths}`;
}
