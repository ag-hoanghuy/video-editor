import { Music } from 'lucide-react';
import { TimelineFilmstrip } from './timeline-filmstrip';
import type { FilmstripFrameManager } from '../lib/filmstrip-frame-manager';
import { formatMediaDuration, type LocalMediaItem } from '../lib/local-media';
import { getTimelineClipDuration, getTimelineClipSpeed, type TimelineClip } from '../lib/timeline';

interface TimelineClipVisualProps {
  clip: TimelineClip;
  clipWidth: number;
  // null với clip chữ: không có tệp, không có dải khung hình.
  media: LocalMediaItem | null;
  filmstripManager: FilmstripFrameManager;
  isSelected: boolean;
  scrollRoot: HTMLDivElement | null;
}

export function TimelineClipVisual({
  clip,
  clipWidth,
  media,
  filmstripManager,
  isSelected,
  scrollRoot,
}: TimelineClipVisualProps) {
  const speed = getTimelineClipSpeed(clip);

  return (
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
        <strong>{media?.name ?? clip.text?.content ?? ''}</strong>
        <span>{formatMediaDuration(getTimelineClipDuration(clip))}</span>
        {speed !== 1 ? (
          <span className="timeline-clip-speed">
            {speed.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}×
          </span>
        ) : null}
      </div>
    </div>
  );
}
