import type { ProjectTransitionType } from '@ag-go-video-editor/shared';
import { getTimelineClipSpeed, type TimelineClip, type TimelineClipTransition } from './timeline';
import type { TimelineMediaSpan } from './timeline-layers';
import { getTimelineClipEnd, type TimelineTrack } from './timeline-tracks';

export interface TransitionOption {
  type: ProjectTransitionType;
  label: string;
}

export const transitionOptions: readonly TransitionOption[] = [
  { type: 'dissolve', label: 'Hòa tan' },
  { type: 'fade-black', label: 'Mờ qua đen' },
  { type: 'fade-white', label: 'Mờ qua trắng' },
  { type: 'slide', label: 'Trượt' },
  { type: 'wipe', label: 'Xóa ngang' },
  { type: 'zoom', label: 'Phóng to' },
];

export function getTransitionLabel(type: ProjectTransitionType): string {
  return transitionOptions.find((option) => option.type === type)?.label ?? type;
}

export interface TransitionLayerEffect {
  opacity?: number;
  transform?: string;
  clipPath?: string;
}

export interface TransitionFrameEffect {
  outgoing: TransitionLayerEffect;
  incoming: TransitionLayerEffect;
  // Lớp màu phủ cả khung (mờ qua đen/trắng).
  dip: { color: string; opacity: number } | null;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(Math.max((value - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
}

/*
 * Hiệu ứng tại tiến độ 0..1, bắt chước bộ lọc xfade của bản MP4: dissolve = fade, slide = slideleft
 * (clip trước bị đẩy sang trái), wipe = wiperight (clip sau lộ dần từ trái sang phải), zoom = zoomin
 * (nửa đầu phóng to clip trước, nửa sau hòa sang clip sau). Mờ qua màu: nửa đầu tối dần, nửa sau sáng dần.
 */
export function getTransitionFrameEffect(
  type: ProjectTransitionType,
  progress: number,
): TransitionFrameEffect {
  const p = Math.min(Math.max(progress, 0), 1);
  const none: TransitionFrameEffect = { outgoing: {}, incoming: {}, dip: null };

  switch (type) {
    case 'dissolve':
      return { ...none, incoming: { opacity: p } };
    case 'fade-black':
    case 'fade-white':
      return {
        ...none,
        dip: {
          color: type === 'fade-black' ? '#000000' : '#FFFFFF',
          opacity: p < 0.5 ? p * 2 : (1 - p) * 2,
        },
      };
    case 'slide':
      return {
        ...none,
        outgoing: { transform: `translateX(${-p * 100}%)` },
        incoming: { transform: `translateX(${(1 - p) * 100}%)` },
      };
    case 'wipe':
      return { ...none, incoming: { clipPath: `inset(0 ${(1 - p) * 100}% 0 0)` } };
    case 'zoom':
      return {
        ...none,
        outgoing: { transform: `scale(${1 + 5 * smoothstep(0, 0.5, p)})` },
        incoming: { opacity: smoothstep(0.5, 1, p) },
      };
  }
}

// Mờ qua màu không cần clip kia: nửa đầu là clip trước, nửa sau là clip sau.
export function needsTransitionCompanion(type: ProjectTransitionType): boolean {
  return type !== 'fade-black' && type !== 'fade-white';
}

/*
 * Clip không do bộ phát chính hiện trong lúc chuyển cảnh: clip sau phát sớm trước điểm nối (vẽ trên),
 * clip trước phát tiếp sau điểm nối (vẽ dưới). Thiếu phần nguồn thì đứng ở khung đầu/cuối như MP4.
 */
export interface TransitionCompanion {
  key: string;
  clip: TimelineClip;
  role: 'incoming' | 'outgoing';
  // null với ảnh (không cần đồng bộ thời gian).
  span: TimelineMediaSpan | null;
  isVisible: boolean;
  effect: TransitionLayerEffect;
}

export interface TransitionPreviewState {
  // Hiệu ứng áp lên lớp của bộ phát chính; null khi không ở trong chuyển cảnh.
  main: TransitionLayerEffect | null;
  companions: TransitionCompanion[];
  dip: { color: string; opacity: number } | null;
}

interface TransitionWindow {
  outgoing: TimelineClip;
  incoming: TimelineClip;
  transition: TimelineClipTransition;
  cut: number;
  start: number;
  end: number;
}

// Nạp trước clip kia một khoảng để khung hình có sẵn khi chuyển cảnh bắt đầu.
const companionPreloadSeconds = 1.5;

function getTransitionWindows(tracks: readonly TimelineTrack[]): TransitionWindow[] {
  const clips = tracks[0]?.clips ?? [];

  return clips.flatMap((clip, index) => {
    const nextClip = clips[index + 1];

    if (!clip.transition || !nextClip) {
      return [];
    }

    const cut = getTimelineClipEnd(clip);
    const half = clip.transition.duration / 2;

    return [
      {
        outgoing: clip,
        incoming: nextClip,
        transition: clip.transition,
        cut,
        start: cut - half,
        end: cut + half,
      },
    ];
  });
}

function companionSpan(
  key: string,
  window: TransitionWindow,
  role: TransitionCompanion['role'],
  mediaDuration: number | null,
): TimelineMediaSpan | null {
  const clip = role === 'incoming' ? window.incoming : window.outgoing;

  if (clip.kind !== 'video') {
    return null;
  }

  const speed = getTimelineClipSpeed(clip);
  const common = { id: key, mediaId: clip.mediaId, speed, muted: true, volume: 0 };

  if (role === 'incoming') {
    const start = Math.max(window.start, window.cut - clip.trimStart / speed);
    return {
      ...common,
      start,
      end: window.cut,
      sourceStart: clip.trimStart - (window.cut - start) * speed,
    };
  }

  const availableAfter =
    mediaDuration === null ? Number.POSITIVE_INFINITY : (mediaDuration - clip.trimEnd) / speed;

  return {
    ...common,
    start: window.cut,
    end: Math.min(window.end, window.cut + Math.max(0, availableAfter)),
    sourceStart: clip.trimEnd,
  };
}

export function getTransitionPreviewState(
  tracks: readonly TimelineTrack[],
  time: number,
  mediaDurations: ReadonlyMap<string, number | null>,
): TransitionPreviewState {
  const state: TransitionPreviewState = { main: null, companions: [], dip: null };

  for (const window of getTransitionWindows(tracks)) {
    if (time < window.start - companionPreloadSeconds || time >= window.end) {
      continue;
    }

    const isActive = time >= window.start;
    const isBeforeCut = time < window.cut;
    const effect = getTransitionFrameEffect(
      window.transition.type,
      (time - window.start) / window.transition.duration,
    );

    if (isActive) {
      state.main = isBeforeCut ? effect.outgoing : effect.incoming;
      state.dip = effect.dip;
    }

    if (!needsTransitionCompanion(window.transition.type)) {
      continue;
    }

    for (const role of ['outgoing', 'incoming'] as const) {
      const clip = role === 'incoming' ? window.incoming : window.outgoing;

      const key = `${window.outgoing.id}:${role}`;

      state.companions.push({
        key,
        clip,
        role,
        span: companionSpan(key, window, role, mediaDurations.get(clip.mediaId) ?? null),
        isVisible: isActive && (role === 'incoming' ? isBeforeCut : !isBeforeCut),
        effect: role === 'incoming' ? effect.incoming : effect.outgoing,
      });
    }
  }

  return state;
}
