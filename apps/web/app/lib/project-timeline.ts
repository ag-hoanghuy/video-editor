import type {
  ProjectCanvas,
  ProjectTimeline,
  ProjectTimelineClip,
} from '@ag-go-video-editor/shared';
import { defaultCanvasBackground, defaultProjectCanvas } from './canvas';
import type { LocalMediaItem } from './local-media';
import type { TimelineClip } from './timeline';
import { createTimelineTracks, mainTimelineTrackId, type TimelineTrack } from './timeline-tracks';

// Media vừa nhập dùng id tạm trên máy; dự án phải lưu assetId trên máy chủ để mở lại được.
export function toProjectTimeline(
  tracks: readonly TimelineTrack[],
  mediaItems: readonly LocalMediaItem[],
  canvas: ProjectCanvas,
  background: string = defaultCanvasBackground,
): ProjectTimeline | null {
  const assetIds = new Map(mediaItems.map((media) => [media.id, media.assetId]));
  let isWaitingForUpload = false;

  const toProjectClip = (clip: TimelineClip): ProjectTimelineClip => {
    const common = {
      id: clip.id,
      kind: clip.kind,
      start: clip.start,
      trimStart: clip.trimStart,
      trimEnd: clip.trimEnd,
      ...(clip.speed !== undefined && clip.speed !== 1 ? { speed: clip.speed } : {}),
      ...(clip.transform ? { transform: clip.transform } : {}),
      ...(clip.volume !== undefined ? { volume: clip.volume } : {}),
      ...(clip.fadeIn ? { fadeIn: clip.fadeIn } : {}),
      ...(clip.fadeOut ? { fadeOut: clip.fadeOut } : {}),
      ...(clip.transition ? { transition: clip.transition } : {}),
    };

    if (clip.kind === 'text') {
      return { ...common, ...(clip.text ? { text: clip.text } : {}) };
    }

    // Không có trong thư viện nghĩa là clip mở từ dự án đã lưu: mediaId chính là assetId.
    const assetId = assetIds.has(clip.mediaId) ? assetIds.get(clip.mediaId) : clip.mediaId;

    if (!assetId) {
      isWaitingForUpload = true;
    }

    return { ...common, assetId: assetId ?? '' };
  };

  const timeline: ProjectTimeline = {
    canvas,
    ...(background === defaultCanvasBackground ? {} : { background }),
    tracks: tracks.map((track) => ({
      id: track.id,
      ...(track.kind ? { kind: track.kind } : {}),
      muted: track.muted,
      clips: track.clips.map(toProjectClip),
    })),
  };

  return isWaitingForUpload ? null : timeline;
}

function fromProjectClip(clip: ProjectTimelineClip): TimelineClip {
  return {
    id: clip.id,
    mediaId: clip.assetId ?? '',
    kind: clip.kind,
    start: clip.start,
    trimStart: clip.trimStart,
    trimEnd: clip.trimEnd,
    ...(clip.speed !== undefined && clip.speed !== 1 ? { speed: clip.speed } : {}),
    ...(clip.transform ? { transform: clip.transform } : {}),
    ...(clip.text ? { text: clip.text } : {}),
    ...(clip.volume !== undefined ? { volume: clip.volume } : {}),
    ...(clip.fadeIn !== undefined ? { fadeIn: clip.fadeIn } : {}),
    ...(clip.fadeOut !== undefined ? { fadeOut: clip.fadeOut } : {}),
    ...(clip.transition ? { transition: clip.transition } : {}),
  };
}

// Media từ máy chủ có id trùng assetId nên clip mở lại tham chiếu thẳng tới mục trong thư viện.
export function fromProjectTimeline(timeline: ProjectTimeline): {
  tracks: TimelineTrack[];
  canvas: ProjectCanvas;
  background: string;
} {
  const tracks = timeline.tracks.map((track): TimelineTrack => ({
    id: track.id,
    ...(track.kind ? { kind: track.kind } : {}),
    muted: track.muted,
    clips: track.clips.map(fromProjectClip),
  }));

  return {
    tracks: tracks[0]?.id === mainTimelineTrackId ? tracks : createTimelineTracks(),
    canvas: timeline.canvas ?? defaultProjectCanvas,
    background: timeline.background ?? defaultCanvasBackground,
  };
}

export function getProjectSaveKey(name: string, timeline: ProjectTimeline): string {
  return JSON.stringify({ name, timeline });
}
