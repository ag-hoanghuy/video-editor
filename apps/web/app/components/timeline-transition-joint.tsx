import { Plus } from 'lucide-react';
import { getTransitionLabel } from '../lib/timeline-transitions';
import type { TimelineTransitionJoint } from '../lib/timeline-tracks';
import { TransitionIcon } from './transition-panel';

interface TimelineTransitionJointButtonProps {
  joint: TimelineTransitionJoint;
  pixelsPerSecond: number;
  isSelected: boolean;
  onSelect: (leftClipId: string) => void;
}

// Nút giữa hai clip trên track chính; có chuyển cảnh thì hiện thành khối dài đúng thời lượng như CapCut.
export function TimelineTransitionJointButton({
  joint,
  pixelsPerSecond,
  isSelected,
  onSelect,
}: TimelineTransitionJointButtonProps) {
  const { transition } = joint;
  const label = transition
    ? `Chuyển cảnh ${getTransitionLabel(transition.type)}, ${transition.duration.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} giây`
    : 'Thêm chuyển cảnh';
  const width = transition ? Math.max(18, transition.duration * pixelsPerSecond) : 18;

  return (
    <button
      className={`timeline-transition-joint${transition ? ' timeline-transition-joint-filled' : ''}${
        isSelected ? ' timeline-transition-joint-selected' : ''
      }`}
      type="button"
      style={{ left: joint.time * pixelsPerSecond, width }}
      aria-label={label}
      aria-pressed={isSelected}
      title={label}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        // Không để vùng timeline tua playhead hoặc bỏ chọn khi bấm vào điểm nối.
        event.stopPropagation();
        onSelect(joint.leftClipId);
      }}
    >
      {transition ? (
        <TransitionIcon type={transition.type} size={12} />
      ) : (
        <Plus size={12} aria-hidden="true" />
      )}
    </button>
  );
}
