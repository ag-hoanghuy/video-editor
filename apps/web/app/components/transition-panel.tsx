import { minimumTransitionDuration, type ProjectTransitionType } from '@ag-go-video-editor/shared';
import { Button, InputNumber, Slider } from 'antd';
import {
  Blend,
  CopyCheck,
  Maximize2,
  Moon,
  MoveHorizontal,
  SquareSplitHorizontal,
  Sun,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { useRef } from 'react';
import type { TimelineClipTransition } from '../lib/timeline';
import { getTransitionLabel, transitionOptions } from '../lib/timeline-transitions';
import type { TimelineTransitionJoint } from '../lib/timeline-tracks';

const transitionIcons: Record<ProjectTransitionType, LucideIcon> = {
  dissolve: Blend,
  'fade-black': Moon,
  'fade-white': Sun,
  slide: MoveHorizontal,
  wipe: SquareSplitHorizontal,
  zoom: Maximize2,
};

export function TransitionIcon({ type, size }: { type: ProjectTransitionType; size: number }) {
  const Icon = transitionIcons[type];
  return <Icon size={size} aria-hidden="true" />;
}

interface TransitionPanelProps {
  joint: TimelineTransitionJoint | null;
  onSelect: (type: ProjectTransitionType) => void;
}

export function TransitionPanel({ joint, onSelect }: TransitionPanelProps) {
  const canApply = joint !== null && joint.maximumDuration >= minimumTransitionDuration;

  return (
    <section className="media-library transition-panel" aria-label="Chuyển cảnh">
      <div className="panel-heading">
        <h1>Chuyển cảnh</h1>
      </div>
      <ul className="transition-grid">
        {transitionOptions.map(({ type, label }) => {
          const isActive = joint?.transition?.type === type;

          return (
            <li key={type}>
              <button
                className={`transition-tile${isActive ? ' transition-tile-active' : ''}`}
                type="button"
                disabled={!canApply}
                aria-pressed={isActive}
                onClick={() => onSelect(type)}
              >
                <span className="transition-tile-sample">
                  <TransitionIcon type={type} size={22} />
                </span>
                <span className="transition-tile-label">{label}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="media-library-hint">
        {joint === null
          ? 'Chọn điểm nối giữa hai clip trên track chính (nút giữa hai clip) hoặc chọn một clip trên track chính, rồi chọn hiệu ứng.'
          : canApply
            ? 'Hiệu ứng áp vào điểm nối đang chọn, căn giữa điểm nối và không làm đổi độ dài video.'
            : 'Hai clip ở điểm nối này quá ngắn để thêm chuyển cảnh.'}
      </p>
    </section>
  );
}

interface TransitionPropertiesProps {
  joint: TimelineTransitionJoint;
  onChange: (transition: TimelineClipTransition, transient: boolean) => void;
  onEditStart: () => void;
  onEditEnd: () => void;
  onApplyToAll: (transition: TimelineClipTransition) => void;
  onRemove: () => void;
}

const formatSeconds = (value: number) =>
  value.toLocaleString('vi-VN', { maximumFractionDigits: 1, minimumFractionDigits: 1 });

export function TransitionProperties({
  joint,
  onChange,
  onEditStart,
  onEditEnd,
  onApplyToAll,
  onRemove,
}: TransitionPropertiesProps) {
  const isDraggingSliderRef = useRef(false);
  const transition = joint.transition;
  // Làm tròn xuống 0,1 giây để thanh trượt không vượt giới hạn của hai clip.
  const maximum = Math.max(minimumTransitionDuration, Math.floor(joint.maximumDuration * 10) / 10);
  const startSliderDrag = () => {
    isDraggingSliderRef.current = true;
    onEditStart();
    window.addEventListener(
      'pointerup',
      () => {
        isDraggingSliderRef.current = false;
        onEditEnd();
      },
      { once: true },
    );
  };

  return (
    <aside className="properties-panel" aria-label="Thuộc tính chuyển cảnh">
      <div className="properties-heading">
        <span className="panel-kicker">Chuyển cảnh</span>
        <strong className="properties-title">
          {transition ? getTransitionLabel(transition.type) : 'Chưa có chuyển cảnh'}
        </strong>
      </div>

      {transition ? (
        <>
          <div className="properties-field">
            <span>Thời lượng</span>
            <div className="properties-inline">
              <div className="properties-inline-slider" onPointerDown={startSliderDrag}>
                <Slider
                  min={minimumTransitionDuration}
                  max={maximum}
                  step={0.1}
                  value={Math.min(transition.duration, maximum)}
                  tooltip={{ formatter: (value) => `${formatSeconds(value ?? 0)} giây` }}
                  aria-label="Thời lượng chuyển cảnh"
                  onChange={(value) =>
                    onChange({ ...transition, duration: value }, isDraggingSliderRef.current)
                  }
                />
              </div>
              <InputNumber
                className="properties-number properties-number-compact"
                min={minimumTransitionDuration}
                max={maximum}
                step={0.1}
                precision={1}
                suffix="giây"
                value={transition.duration}
                aria-label="Số giây chuyển cảnh"
                onChange={(value) => {
                  if (value !== null) {
                    onChange({ ...transition, duration: value }, false);
                  }
                }}
              />
            </div>
          </div>
          <span className="properties-hint">
            Dài tối đa {formatSeconds(maximum)} giây (nửa clip ngắn hơn trong hai clip).
          </span>
          <Button block icon={<CopyCheck size={14} />} onClick={() => onApplyToAll(transition)}>
            Áp dụng cho tất cả
          </Button>
          <Button block danger icon={<Trash2 size={14} />} onClick={onRemove}>
            Xóa chuyển cảnh
          </Button>
        </>
      ) : (
        <span className="properties-hint">
          Chọn một hiệu ứng trong bảng Chuyển cảnh bên trái để áp vào điểm nối này.
        </span>
      )}
    </aside>
  );
}
