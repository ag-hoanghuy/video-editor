import {
  applyProjectTextCase,
  defaultTextLineHeight,
  textLayout,
  type ProjectCanvas,
} from '@ag-go-video-editor/shared';
import { getTextFontStack } from './text-fonts';
import {
  getClipSourceTimeAtOffset,
  getTimelineClipDuration,
  getTimelineClipSpeed,
  identityClipTransform,
  timelineComparisonEpsilon,
  type TimelineClip,
  type TimelineClipTransform,
  type TimelineTextStyle,
} from './timeline';
import { getClipAudioGain } from './timeline-audio';
import { getTimelineClipEnd, isAudioTimelineTrack, type TimelineTrack } from './timeline-tracks';

export interface TimelineLayer {
  clip: TimelineClip;
  trackIndex: number;
  muted: boolean;
}

export interface TimelineMediaSpan {
  id: string;
  mediaId: string;
  start: number;
  end: number;
  sourceStart: number;
  speed: number;
  muted: boolean;
  // Mức tiếng 0..1 tại thời điểm đang xem (âm lượng nhân fade).
  volume: number;
}

export interface LayerBox {
  centerX: number;
  centerY: number;
  width: number;
  height: number;
}

// Giữ mượt: quá số này thì chỉ hiện các lớp video phủ cao nhất.
export const maximumOverlayVideoLayers = 4;
// Cỡ chữ CapCut quy đổi sang pixel theo chiều cao khung (hiệu chỉnh theo ảnh chụp CapCut).
export const textSizeToCanvasHeightRatio = 1 / 108;

const preloadLookaheadSeconds = 1.5;

function isClipActiveAt(clip: TimelineClip, time: number): boolean {
  return clip.start <= time + timelineComparisonEpsilon && time < getTimelineClipEnd(clip);
}

function toSpan(clip: TimelineClip, muted: boolean, time: number): TimelineMediaSpan {
  const end = clip.start + getTimelineClipDuration(clip);
  const sourceTime = getClipSourceTimeAtOffset(
    clip,
    Math.min(Math.max(0, time - clip.start), end - clip.start),
  );

  return {
    id: clip.id,
    mediaId: clip.mediaId,
    start: clip.start,
    end,
    sourceStart: clip.trimStart,
    speed: getTimelineClipSpeed(clip),
    muted,
    volume: getClipAudioGain(clip, sourceTime),
  };
}

// Lớp đang hiện trên các track phủ (bỏ track chính và track âm thanh), xếp từ dưới lên trên.
export function getOverlayLayersAt(
  tracks: readonly TimelineTrack[],
  time: number,
): TimelineLayer[] {
  const layers = tracks.flatMap((track, trackIndex) =>
    trackIndex === 0 || isAudioTimelineTrack(track)
      ? []
      : track.clips
          .filter((clip) => isClipActiveAt(clip, time))
          .map((clip) => ({ clip, trackIndex, muted: track.muted })),
  );
  const videoLayers = layers.filter((layer) => layer.clip.kind === 'video');
  const hiddenVideos = new Set(
    videoLayers
      .slice(0, Math.max(0, videoLayers.length - maximumOverlayVideoLayers))
      .map((layer) => layer.clip.id),
  );

  return layers.filter((layer) => !hiddenVideos.has(layer.clip.id));
}

// Clip chữ trên cùng nằm dưới con trỏ; tọa độ tính theo khung xem trước.
export function findTextClipAt(
  tracks: readonly TimelineTrack[],
  time: number,
  point: { x: number; y: number },
  frame: { width: number; height: number },
): TimelineClip | null {
  const layer = getOverlayLayersAt(tracks, time).findLast(({ clip }) => {
    if (clip.kind !== 'text' || !clip.text) {
      return false;
    }

    const box = measureTextLayerBox(clip.text, getClipTransform(clip), frame);
    return (
      Math.abs(point.x - box.centerX) <= box.width / 2 &&
      Math.abs(point.y - box.centerY) <= box.height / 2
    );
  });

  return layer?.clip ?? null;
}

// Video phủ đang hiện hoặc sắp hiện (nạp trước) cần thẻ video được đồng bộ theo timeline.
export function getOverlayVideoSpans(
  tracks: readonly TimelineTrack[],
  time: number,
): TimelineMediaSpan[] {
  const visibleIds = new Set(getOverlayLayersAt(tracks, time).map((layer) => layer.clip.id));

  return tracks.flatMap((track, trackIndex) =>
    trackIndex === 0
      ? []
      : track.clips
          .filter(
            (clip) =>
              clip.kind === 'video' &&
              (visibleIds.has(clip.id) ||
                (clip.start > time && clip.start - time <= preloadLookaheadSeconds)),
          )
          .map((clip) => toSpan(clip, track.muted, time)),
  );
}

// Clip nhạc đang phát hoặc sắp phát (nạp trước) trên các track âm thanh.
export function getAudioSpans(tracks: readonly TimelineTrack[], time: number): TimelineMediaSpan[] {
  return tracks.flatMap((track) =>
    isAudioTimelineTrack(track)
      ? track.clips
          .filter(
            (clip) =>
              isClipActiveAt(clip, time) ||
              (clip.start > time && clip.start - time <= preloadLookaheadSeconds),
          )
          .map((clip) => toSpan(clip, track.muted, time))
      : [],
  );
}

export function getClipTransform(clip: TimelineClip): TimelineClipTransform {
  return clip.transform ?? identityClipTransform;
}

// Media ở scale 1 vừa khít trong khung (như object-fit: contain), rồi thu phóng và dời quanh tâm.
export function getMediaLayerBox(
  transform: TimelineClipTransform,
  frame: { width: number; height: number },
  mediaAspectRatio: number | null,
): LayerBox {
  const frameAspectRatio = frame.width / frame.height;
  const aspectRatio =
    mediaAspectRatio && mediaAspectRatio > 0 ? mediaAspectRatio : frameAspectRatio;
  const fitWidth = aspectRatio >= frameAspectRatio ? frame.width : frame.height * aspectRatio;
  const fitHeight = aspectRatio >= frameAspectRatio ? frame.width / aspectRatio : frame.height;

  return {
    centerX: frame.width / 2 + (transform.x * frame.width) / 2,
    centerY: frame.height / 2 - (transform.y * frame.height) / 2,
    width: fitWidth * transform.scale,
    height: fitHeight * transform.scale,
  };
}

// CSS cho thẻ phủ kín khung: dời theo x, y rồi xoay, lật và thu phóng quanh tâm.
export function getLayerTransformStyle(
  transform: TimelineClipTransform,
  frame: { width: number; height: number },
): string {
  const offsetX = (transform.x * frame.width) / 2;
  const offsetY = (-transform.y * frame.height) / 2;
  const rotation = transform.rotation ? ` rotate(${transform.rotation}deg)` : '';
  const scaleX = transform.scale * (transform.flipX ? -1 : 1);
  const scaleY = transform.scale * (transform.flipY ? -1 : 1);
  const scale = scaleX === scaleY ? `scale(${scaleX})` : `scale(${scaleX}, ${scaleY})`;

  return `translate(${offsetX}px, ${offsetY}px)${rotation} ${scale}`;
}

export function getLayerOpacity(transform: TimelineClipTransform): number {
  return Math.min(Math.max(transform.opacity ?? 1, 0), 1);
}

export function getTextFontSize(size: number, frameHeight: number): number {
  return size * frameHeight * textSizeToCanvasHeightRatio;
}

export function toCanvasPixels(
  transform: TimelineClipTransform,
  canvas: ProjectCanvas,
): { x: number; y: number } {
  return {
    x: Math.round((transform.x * canvas.width) / 2),
    y: Math.round((transform.y * canvas.height) / 2),
  };
}

export function fromCanvasPixels(
  pixels: { x: number; y: number },
  canvas: ProjectCanvas,
): { x: number; y: number } {
  return { x: (pixels.x * 2) / canvas.width, y: (pixels.y * 2) / canvas.height };
}

let measureContext: CanvasRenderingContext2D | null = null;

/*
 * Ước lượng khung chữ bằng canvas (cùng font, ngắt dòng ở 90% bề rộng khung như CapCut); máy chủ
 * ngắt dòng MP4 theo đúng quy tắc này. Có hộp nền thì khung gồm cả phần lề của hộp.
 */
export function measureTextLayerBox(
  text: TimelineTextStyle,
  transform: TimelineClipTransform,
  frame: { width: number; height: number },
): LayerBox {
  const fontSize = getTextFontSize(text.size, frame.height);
  const maxWidth = frame.width * textLayout.maxWidthRatio;
  const content = applyProjectTextCase(text.content, text.textCase);
  const lineHeight = text.lineHeight ?? defaultTextLineHeight;
  measureContext ??=
    typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  let lineCount = 0;
  let width = 0;

  if (measureContext) {
    measureContext.font = `${text.italic ? 'italic ' : ''}${text.bold ? 700 : 400} ${fontSize}px ${getTextFontStack(text.font)}`;

    for (const paragraph of content.split('\n')) {
      let line = '';

      for (const word of paragraph.split(' ')) {
        const candidate = line ? `${line} ${word}` : word;

        if (line && measureContext.measureText(candidate).width > maxWidth) {
          width = Math.max(width, measureContext.measureText(line).width);
          lineCount += 1;
          line = word;
        } else {
          line = candidate;
        }
      }

      width = Math.max(width, measureContext.measureText(line).width);
      lineCount += 1;
    }
  }

  const boxPadding = text.backgroundColor
    ? { x: textLayout.boxPaddingX * 2, y: textLayout.boxPaddingY * 2 }
    : { x: 0.4, y: 0.2 };

  return {
    centerX: frame.width / 2 + (transform.x * frame.width) / 2,
    centerY: frame.height / 2 - (transform.y * frame.height) / 2,
    width: Math.min(maxWidth, width) + fontSize * boxPadding.x,
    height: Math.max(1, lineCount) * fontSize * lineHeight + fontSize * boxPadding.y,
  };
}
