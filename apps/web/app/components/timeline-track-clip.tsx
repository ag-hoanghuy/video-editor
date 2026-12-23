import { useDraggable } from '@dnd-kit/core';
import { Music } from 'lucide-react';
import type { CSSProperties } from 'react';
import { TimelineFilmstrip } from './timeline-filmstrip';
import { TimelineTrimHandle } from './timeline-trim-handle';
import { getTimelineClipDndId, type EditorDragData } from '../lib/editor-dnd';
import type { FilmstripFrameManager } from '../lib/filmstrip-frame-manager';
import { formatMediaDuration, type LocalMediaItem } from '../lib/local-media';
import {
  getTimelineClipDuration,
  getTimelineClipGrabInset,
  getTimelineClipSpeed,
  getTimelineClipWidth,
  type TimelineClip,
  type TimelineTrimEdge,
} from '../lib/timeline';
import { getTimelineClipMediaDuration } from '../lib/timeline-tracks';

interface TimelineTrackClipProps {
  clip: TimelineClip;
  // null với clip chữ: không có tệp, không có dải khung hình.
  media: LocalMediaItem | null;
  filmstripManager: FilmstripFrameManager;
  isSelected: boolean;
  pixelsPerSecond: number;
  scrollRoot: HTMLDivElement | null;
  getSnapTargets: (edge: TimelineTrimEdge) => number[];
  onSelect: (clip: TimelineClip) => void;
  onTrimCancel: () => void;
  onTrimCommit: () => void;
  onTrim: (
    clipId: string,
    edge: TimelineTrimEdge,
    requestedSourceTime: number,
    mediaDuration: number,
  ) => void;
  onTrimStart: (clip: TimelineClip) => void;
}

export function TimelineTrackClip({
  clip,
  media,
  filmstripManager,
  isSelected,
  pixelsPerSecond,
  scrollRoot,
  getSnapTargets,
  onSelect,
  onTrimCancel,
  onTrimCommit,
  onTrim,
  onTrimStart,
}: TimelineTrackClipProps) {
  const dragData = { type: 'timeline-clip', clipId: clip.id } satisfies EditorDragData;
  const { attributes, isDragging, listeners, setNodeRef } = useDraggable({
    id: getTimelineClipDndId(clip.id),
    data: dragData,
  });
  const clipWidth = getTimelineClipWidth(clip, pixelsPerSecond);
  const durationLabel = formatMediaDuration(getTimelineClipDuration(clip));
  const speed = getTimelineClipSpeed(clip);
  const name = media?.name ?? clip.text?.content ?? '';
  // Clip giữ nguyên chỗ (mờ đi) khi kéo; vị trí thả mới được vẽ bằng khung xem trước trên track đích.
  const grabInset = getTimelineClipGrabInset(clipWidth);
  const style = {
    left: clip.start * pixelsPerSecond,
    width: clipWidth,
    '--clip-grab-inset': `${grabInset}px`,
  } as CSSProperties;
  const trimHandleProps = {
    clip,
    clipStart: clip.start,
    mediaDuration: getTimelineClipMediaDuration(clip, media?.duration ?? null),
    pixelsPerSecond,
    getSnapTargets,
    onTrimCancel,
    onTrimCommit,
    onTrimStart,
    onTrim,
  };

  return (
    <div
      ref={setNodeRef}
      className={`timeline-clip${media ? '' : ' timeline-clip-text'}${clip.kind === 'audio' ? ' timeline-clip-audio' : ''}${isSelected ? ' timeline-clip-selected-container' : ''}${isDragging ? ' timeline-clip-dragging' : ''}${grabInset > 0 ? ' timeline-clip-narrow' : ''}`}
      style={style}
      aria-label={`${name}, ${durationLabel}`}
      onClick={() => onSelect(clip)}
      {...attributes}
      {...listeners}
    >
      <div className={`timeline-clip-visual${isSelected ? ' timeline-clip-selected' : ''}`}>
        {media && clip.kind !== 'audio' ? (
          <TimelineFilmstrip
            clip={clip}
            clipWidth={clipWidth}
            media={media}
            manager={filmstripManager}
            scrollRoot={scrollRoot}
          />
        ) : null}
        <div className="timeline-clip-copy">
          {clip.kind === 'audio' ? <Music size={12} aria-hidden="true" /> : null}
          <strong>{name}</strong>
          <span>{durationLabel}</span>
          {speed !== 1 ? (
            <span className="timeline-clip-speed">
              {speed.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}×
            </span>
          ) : null}
        </div>
      </div>
      {grabInset > 0 ? <span className="timeline-clip-grab-area" aria-hidden="true" /> : null}
      <TimelineTrimHandle edge="start" {...trimHandleProps} />
      <TimelineTrimHandle edge="end" {...trimHandleProps} />
    </div>
  );
}
