import {
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { formatTimelineTime } from '../lib/timeline';

interface TimelinePlayheadProps {
  currentTime: number;
  positionX: number;
  onScrubStart: () => void;
  onScrubMove: (clientX: number) => void;
  onScrubEnd: (clientX: number) => void;
  onScrubCancel: () => void;
}

export function TimelinePlayhead({
  currentTime,
  positionX,
  onScrubStart,
  onScrubMove,
  onScrubEnd,
  onScrubCancel,
}: TimelinePlayheadProps) {
  const activePointerIdRef = useRef<number | null>(null);
  const pointerOffsetXRef = useRef(0);
  const [isScrubbing, setIsScrubbing] = useState(false);

  const handlePointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (!event.isPrimary || event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    const rectangle = event.currentTarget.getBoundingClientRect();
    pointerOffsetXRef.current = event.clientX - (rectangle.left + rectangle.width / 2);
    activePointerIdRef.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    onScrubStart();
    setIsScrubbing(true);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (activePointerIdRef.current !== event.pointerId) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    onScrubMove(event.clientX - pointerOffsetXRef.current);
  };

  const finishScrubbing = (event: ReactPointerEvent<HTMLElement>) => {
    if (activePointerIdRef.current !== event.pointerId) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    onScrubEnd(event.clientX - pointerOffsetXRef.current);

    activePointerIdRef.current = null;
    pointerOffsetXRef.current = 0;

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    setIsScrubbing(false);
  };

  const cancelScrubbing = (event: ReactPointerEvent<HTMLElement>) => {
    if (activePointerIdRef.current !== event.pointerId) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    activePointerIdRef.current = null;
    pointerOffsetXRef.current = 0;

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    onScrubCancel();
    setIsScrubbing(false);
  };

  const handleLostPointerCapture = (event: ReactPointerEvent<HTMLElement>) => {
    if (activePointerIdRef.current === event.pointerId) {
      activePointerIdRef.current = null;
      pointerOffsetXRef.current = 0;
      onScrubCancel();
      setIsScrubbing(false);
    }
  };

  // Tay nắm và cả đường dọc đều kéo được; bấm không làm timeline bên dưới nhận click (chọn clip, tua).
  const dragHandlers = {
    onClick: (event: ReactMouseEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();
    },
    onPointerDown: handlePointerDown,
    onPointerMove: handlePointerMove,
    onPointerUp: finishScrubbing,
    onPointerCancel: cancelScrubbing,
    onLostPointerCapture: handleLostPointerCapture,
  };

  return (
    <div
      className={`timeline-playhead${isScrubbing ? ' timeline-playhead-scrubbing' : ''}`}
      style={{ left: positionX }}
    >
      <button
        className="timeline-playhead-handle"
        type="button"
        aria-label={`Đầu phát tại ${formatTimelineTime(currentTime)}`}
        {...dragHandlers}
      />
      <span className="timeline-playhead-line" aria-hidden="true" />
      <span className="timeline-playhead-hit-area" aria-hidden="true" {...dragHandlers} />
    </div>
  );
}
