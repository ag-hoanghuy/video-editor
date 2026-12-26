import { useDndContext } from '@dnd-kit/core';
import { TimelineClipVisual } from './timeline-clip-visual';
import type { EditorDragData } from '../lib/editor-dnd';
import type { FilmstripFrameManager } from '../lib/filmstrip-frame-manager';
import { formatMediaDuration, type LocalMediaItem } from '../lib/local-media';
import type { TimelineClip } from '../lib/timeline';

interface EditorDragOverlayProps {
  dragData: EditorDragData | null;
  filmstripManager: FilmstripFrameManager;
  mediaItems: LocalMediaItem[];
  selectedClipId: string | null;
  timelineClips: TimelineClip[];
}

// Như CapCut: kéo clip trên timeline thì chính clip đi theo chuột; DragOverlay đã đặt khung bằng clip gốc.
function TimelineClipDragOverlay({
  clip,
  filmstripManager,
  isSelected,
  media,
}: {
  clip: TimelineClip;
  filmstripManager: FilmstripFrameManager;
  isSelected: boolean;
  media: LocalMediaItem | null;
}) {
  const { activeNodeRect } = useDndContext();

  return (
    <div
      className={`timeline-clip-drag-overlay${media ? '' : ' timeline-clip-text'}${clip.kind === 'audio' ? ' timeline-clip-audio' : ''}`}
    >
      <TimelineClipVisual
        clip={clip}
        clipWidth={activeNodeRect?.width ?? 0}
        media={media}
        filmstripManager={filmstripManager}
        isSelected={isSelected}
        scrollRoot={null}
      />
    </div>
  );
}

export function EditorDragOverlay({
  dragData,
  filmstripManager,
  mediaItems,
  selectedClipId,
  timelineClips,
}: EditorDragOverlayProps) {
  if (!dragData) {
    return null;
  }

  if (dragData.type === 'timeline-clip') {
    const clip = timelineClips.find((item) => item.id === dragData.clipId);

    return clip ? (
      <TimelineClipDragOverlay
        clip={clip}
        filmstripManager={filmstripManager}
        isSelected={clip.id === selectedClipId}
        media={mediaItems.find((item) => item.id === clip.mediaId) ?? null}
      />
    ) : null;
  }

  const media = mediaItems.find((item) => item.id === dragData.mediaId);

  if (!media) {
    return null;
  }

  return (
    <div className="editor-drag-overlay">
      <span
        className="drag-overlay-thumbnail"
        style={media.thumbnailUrl ? { backgroundImage: `url(${media.thumbnailUrl})` } : undefined}
        aria-hidden="true"
      />
      <span className="drag-overlay-copy">
        <strong>{media.name}</strong>
        <span>{formatMediaDuration(media.duration)}</span>
      </span>
    </div>
  );
}
