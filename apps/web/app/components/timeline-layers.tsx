import { applyProjectTextCase } from '@ag-go-video-editor/shared';
import { useEffect, useMemo, useRef } from 'react';
import type { LocalMediaItem } from '../lib/local-media';
import { useTextFonts } from '../lib/text-fonts';
import { getTextStyleProperties } from '../lib/text-style';
import {
  getAudioSpans,
  getClipTransform,
  getLayerOpacity,
  getLayerTransformStyle,
  getOverlayLayersAt,
  getOverlayVideoSpans,
  getTextFontSize,
} from '../lib/timeline-layers';
import { TimelineMediaSync, type SyncedMediaElement } from '../lib/timeline-media-sync';
import type { TimelineTrack } from '../lib/timeline-tracks';

interface TimelineLayersProps {
  tracks: readonly TimelineTrack[];
  mediaItems: readonly LocalMediaItem[];
  timelineTime: number;
  isPlaying: boolean;
  frame: { width: number; height: number };
  // Chữ đang gõ trực tiếp do ô nhập vẽ thay.
  editingClipId: string | null;
}

// Lớp phủ (video/ảnh ở track trên) và chữ, vẽ chồng lên video track chính theo thứ tự track; nhạc phát bằng thẻ audio ẩn.
export function TimelineLayers({
  tracks,
  mediaItems,
  timelineTime,
  isPlaying,
  frame,
  editingClipId,
}: TimelineLayersProps) {
  const mediaById = useMemo(
    () => new Map(mediaItems.map((media) => [media.id, media])),
    [mediaItems],
  );
  // Font chữ nạp từ máy chủ; nạp xong thì vẽ lại bằng đúng font.
  useTextFonts(tracks.flatMap((track) => track.clips.map((clip) => clip.text?.font)));
  const layers = getOverlayLayersAt(tracks, timelineTime);
  const videoSpans = getOverlayVideoSpans(tracks, timelineTime);
  const audioSpans = getAudioSpans(tracks, timelineTime);
  const syncSpans = [...videoSpans, ...audioSpans];
  const visibleIds = new Set(layers.map((layer) => layer.clip.id));
  const mediaElementsRef = useRef(new Map<string, HTMLMediaElement>());
  const syncRef = useRef<TimelineMediaSync | null>(null);
  const latestRef = useRef({ spans: syncSpans, time: timelineTime, isPlaying });

  useEffect(() => {
    syncRef.current = new TimelineMediaSync(
      (spanId): SyncedMediaElement | null => mediaElementsRef.current.get(spanId) ?? null,
    );
  }, []);

  useEffect(() => {
    latestRef.current = { spans: syncSpans, time: timelineTime, isPlaying };
    syncRef.current?.update({ ...latestRef.current, now: performance.now() });
  });

  // Timeline đứng yên thì React không render lại; vòng lặp riêng để phát hiện video chính đang chờ dữ liệu.
  useEffect(() => {
    if (!isPlaying) {
      return;
    }

    let frameId = requestAnimationFrame(function tick() {
      syncRef.current?.update({ ...latestRef.current, now: performance.now() });
      frameId = requestAnimationFrame(tick);
    });

    return () => cancelAnimationFrame(frameId);
  }, [isPlaying]);

  const attachMedia = (clipId: string) => (element: HTMLMediaElement | null) => {
    if (element) {
      mediaElementsRef.current.set(clipId, element);
    } else {
      mediaElementsRef.current.delete(clipId);
    }
  };

  return (
    <div className="timeline-layers" aria-hidden="true">
      {videoSpans.map((span) => {
        const media = mediaById.get(span.mediaId);
        const layer = layers.find((item) => item.clip.id === span.id);
        const clip =
          layer?.clip ?? tracks.flatMap((track) => track.clips).find((item) => item.id === span.id);

        return media && clip ? (
          <video
            key={span.id}
            ref={attachMedia(span.id)}
            className="timeline-layer-media"
            src={media.objectUrl}
            preload="auto"
            playsInline
            muted
            style={{
              transform: getLayerTransformStyle(getClipTransform(clip), frame),
              opacity: getLayerOpacity(getClipTransform(clip)),
              zIndex: layer?.trackIndex ?? 0,
              visibility: visibleIds.has(span.id) ? 'visible' : 'hidden',
            }}
          />
        ) : null;
      })}
      {audioSpans.map((span) => {
        const media = mediaById.get(span.mediaId);

        return media ? (
          <audio key={span.id} ref={attachMedia(span.id)} src={media.objectUrl} preload="auto" />
        ) : null;
      })}
      {layers.map(({ clip, trackIndex }) => {
        const transform = getClipTransform(clip);

        if (clip.kind === 'image') {
          const media = mediaById.get(clip.mediaId);

          return media ? (
            // eslint-disable-next-line @next/next/no-img-element -- ảnh từ blob/R2, next/image không tối ưu được.
            <img
              key={clip.id}
              className="timeline-layer-media"
              src={media.objectUrl}
              alt=""
              style={{
                transform: getLayerTransformStyle(transform, frame),
                opacity: getLayerOpacity(transform),
                zIndex: trackIndex,
              }}
            />
          ) : null;
        }

        if (clip.kind === 'text' && clip.text && clip.id !== editingClipId) {
          return (
            <div
              key={clip.id}
              className="timeline-layer-text"
              style={{
                ...getTextStyleProperties(clip.text, getTextFontSize(clip.text.size, frame.height)),
                left: `${50 + transform.x * 50}%`,
                top: `${50 - transform.y * 50}%`,
                zIndex: trackIndex,
              }}
            >
              {applyProjectTextCase(clip.text.content, clip.text.textCase)}
            </div>
          );
        }

        return null;
      })}
    </div>
  );
}
