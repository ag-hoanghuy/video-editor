import { useEffect, useRef, type CSSProperties } from 'react';
import type { LocalMediaItem } from '../lib/local-media';
import { getClipTransform, getLayerOpacity, getLayerTransformStyle } from '../lib/timeline-layers';
import { TimelineMediaSync, type SyncedMediaElement } from '../lib/timeline-media-sync';
import type { TransitionCompanion, TransitionLayerEffect } from '../lib/timeline-transitions';

// Lớp phủ cả khung trong lúc chuyển cảnh: nền dự án làm khung đặc như từng cảnh của bản MP4.
export function getTransitionLayerStyle(
  effect: TransitionLayerEffect,
  background: string,
): CSSProperties {
  return {
    background,
    opacity: effect.opacity,
    transform: effect.transform,
    clipPath: effect.clipPath,
  };
}

// Đồng bộ thẻ video của clip kia theo đồng hồ timeline giống lớp phủ (TimelineLayers).
export function useTransitionCompanionSync(
  companions: readonly TransitionCompanion[],
  timelineTime: number,
  isPlaying: boolean,
): (key: string) => (element: HTMLVideoElement | null) => void {
  const elementsRef = useRef(new Map<string, HTMLVideoElement>());
  const syncRef = useRef<TimelineMediaSync | null>(null);
  const spans = companions.flatMap((companion) => (companion.span ? [companion.span] : []));
  const latestRef = useRef({ spans, time: timelineTime, isPlaying });

  useEffect(() => {
    syncRef.current = new TimelineMediaSync(
      (spanId): SyncedMediaElement | null => elementsRef.current.get(spanId) ?? null,
    );
  }, []);

  useEffect(() => {
    latestRef.current = { spans, time: timelineTime, isPlaying };
    syncRef.current?.update({ ...latestRef.current, now: performance.now() });
  });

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

  return (key) => (element) => {
    if (element) {
      elementsRef.current.set(key, element);
    } else {
      elementsRef.current.delete(key);
    }
  };
}

interface TransitionCompanionLayerProps {
  companion: TransitionCompanion;
  media: LocalMediaItem | undefined;
  frame: { width: number; height: number };
  background: string;
  attachVideo: (element: HTMLVideoElement | null) => void;
}

export function TransitionCompanionLayer({
  companion,
  media,
  frame,
  background,
  attachVideo,
}: TransitionCompanionLayerProps) {
  if (!media) {
    return null;
  }

  const transform = getClipTransform(companion.clip);
  const mediaStyle = {
    transform: getLayerTransformStyle(transform, frame),
    opacity: getLayerOpacity(transform),
  };

  return (
    <div
      className="transition-companion"
      aria-hidden="true"
      style={{
        ...getTransitionLayerStyle(companion.effect, background),
        visibility: companion.isVisible ? 'visible' : 'hidden',
      }}
    >
      {companion.clip.kind === 'video' ? (
        <video
          ref={attachVideo}
          className="timeline-layer-media"
          src={media.objectUrl}
          preload="auto"
          playsInline
          muted
          style={mediaStyle}
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- ảnh từ blob/R2, next/image không tối ưu được.
        <img className="timeline-layer-media" src={media.objectUrl} alt="" style={mediaStyle} />
      )}
    </div>
  );
}
