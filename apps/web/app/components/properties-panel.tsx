import { Button, Slider, type SliderSingleProps } from 'antd';
import {
  Plus,
  RotateCcw,
  TrianglesCenterlineDashedHorizontal,
  TrianglesCenterlineDashedVertical,
} from 'lucide-react';
import type { ProjectCanvas } from '@ag-go-video-editor/shared';
import { useRef } from 'react';
import type { LocalMediaItem } from '../lib/local-media';
import {
  formatTimelineTime,
  getTimelineClipDuration,
  getTimelineClipSpeed,
  identityClipTransform,
  maximumClipSpeed,
  minimumClipSpeed,
  type TimelineClip,
  type TimelineClipTransform,
  type TimelineTextStyle,
} from '../lib/timeline';
import { getClipAudioSettings, getMaximumClipFade } from '../lib/timeline-audio';
import { fromCanvasPixels, getClipTransform, toCanvasPixels } from '../lib/timeline-layers';
import { canChangeTimelineClipSpeed } from '../lib/timeline-tracks';
import { CommitNumberInput } from './commit-number-input';
import { TextStyleFields } from './text-style-fields';

export interface ClipChanges {
  transform?: TimelineClipTransform;
  text?: TimelineTextStyle;
  volume?: number;
  fadeIn?: number;
  fadeOut?: number;
  speed?: number;
}

interface PropertiesPanelProps {
  canvas: ProjectCanvas;
  clip: TimelineClip;
  media: LocalMediaItem | null;
  // transient: đang kéo thanh trượt, gom cả lần kéo thành một bước hoàn tác.
  onClipChange: (changes: ClipChanges, transient: boolean) => void;
  onClipEditStart: () => void;
  onClipEditEnd: () => void;
}

const clipKindLabels: Record<TimelineClip['kind'], string> = {
  video: 'Video',
  image: 'Ảnh',
  text: 'Chữ',
  audio: 'Âm thanh',
};

const fadeStepSeconds = 0.1;
const maximumRotation = 360;
// Thanh tốc độ chia theo log10 để 1× nằm giữa, nửa chậm (0,1–1×) dễ chỉnh như nửa nhanh (1–10×).
// Nhãn hai đầu canh vào trong để không tràn khỏi thanh trượt.
const speedSliderMarks = {
  [-1]: { label: '0,1×', style: { transform: 'translateX(-5px)' } },
  0: '1×',
  1: { label: '10×', style: { transform: 'translateX(calc(5px - 100%))' } },
};
const minimumScalePercent = 5;
const maximumScaleSliderPercent = 400;
// Kéo góc trên khung xem trước phóng được tới 2000%, ô số phải nhận hết khoảng đó.
const maximumScalePercent = 2000;

function formatSpeed(speed: number): string {
  return speed.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
}

function speedFromSlider(value: number): number {
  const speed = Math.round(10 ** value * 10) / 10;
  return Math.min(maximumClipSpeed, Math.max(minimumClipSpeed, speed));
}

function isIdentityTransform(transform: TimelineClipTransform): boolean {
  return (
    transform.scale === 1 &&
    transform.x === 0 &&
    transform.y === 0 &&
    !transform.rotation &&
    !transform.flipX &&
    !transform.flipY &&
    (transform.opacity ?? 1) === 1
  );
}

function SectionHeading({
  title,
  resetLabel,
  isResetDisabled,
  onReset,
}: {
  title: string;
  resetLabel?: string;
  isResetDisabled?: boolean;
  onReset?: () => void;
}) {
  return (
    <div className="properties-section-heading">
      <strong>{title}</strong>
      {onReset ? (
        <Button
          type="text"
          size="small"
          icon={<RotateCcw size={14} />}
          aria-label={resetLabel}
          title={resetLabel}
          disabled={isResetDisabled}
          onClick={onReset}
        />
      ) : null}
    </div>
  );
}

interface SliderNumberFieldProps {
  label?: string;
  name: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix: string;
  slider?: SliderSingleProps;
  onSliderPointerDown: () => void;
  onSliderChange: (value: number) => void;
  onNumberChange: (value: number) => void;
}

// Thanh trượt cạnh ô số; slider ghi đè khi thang của thanh trượt khác thang của ô số.
function SliderNumberField({
  label,
  name,
  value,
  min,
  max,
  step = 1,
  suffix,
  slider,
  onSliderPointerDown,
  onSliderChange,
  onNumberChange,
}: SliderNumberFieldProps) {
  return (
    <div className="properties-field">
      {label ? <span>{label}</span> : null}
      <div className="properties-inline">
        <div className="properties-inline-slider" onPointerDown={onSliderPointerDown}>
          <Slider
            min={min}
            max={max}
            step={step}
            value={value}
            tooltip={{ formatter: (current) => `${current}${suffix}` }}
            ariaLabelForHandle={name}
            {...slider}
            onChange={onSliderChange}
          />
        </div>
        <CommitNumberInput
          min={min}
          max={max}
          step={step}
          suffix={suffix}
          value={value}
          aria-label={`${name} (ô số)`}
          onCommit={onNumberChange}
        />
      </div>
    </div>
  );
}

export function PropertiesPanel({
  canvas,
  clip,
  media,
  onClipChange,
  onClipEditStart,
  onClipEditEnd,
}: PropertiesPanelProps) {
  const isDraggingSliderRef = useRef(false);
  const transform = getClipTransform(clip);
  const pixels = toCanvasPixels(transform, canvas);
  const setPosition = (axis: 'x' | 'y', value: number) => {
    const next = fromCanvasPixels({ ...pixels, [axis]: value }, canvas);
    onClipChange({ transform: { ...transform, ...next } }, false);
  };
  const setText = (changes: Partial<TimelineTextStyle>, transient = false) => {
    if (clip.text) {
      onClipChange({ text: { ...clip.text, ...changes } }, transient);
    }
  };
  // Gõ liền một lượt là một bước hoàn tác: mở giao dịch ở phím đầu tiên, rời ô mới ghi lịch sử.
  const setTextContent = (content: string) => {
    onClipEditStart();
    setText({ content }, true);
  };
  const audio = getClipAudioSettings(clip);
  const isMedia = clip.kind === 'video' || clip.kind === 'image';
  const setTransform = (changes: Partial<TimelineClipTransform>, transient = false) =>
    onClipChange({ transform: { ...transform, ...changes } }, transient);
  const maximumFade = getMaximumClipFade(clip);
  const speed = getTimelineClipSpeed(clip);
  const sourceDuration = Math.max(0, clip.trimEnd - clip.trimStart);
  const setFade = (edge: 'fadeIn' | 'fadeOut', value: number) =>
    onClipChange({ [edge]: Math.min(maximumFade, Math.max(0, value)) }, false);
  const setScale = (percent: number, transient: boolean) =>
    setTransform({ scale: percent / 100 }, transient);
  const setOpacity = (percent: number, transient: boolean) =>
    setTransform({ opacity: percent / 100 }, transient);
  const setVolume = (percent: number, transient: boolean) =>
    onClipChange({ volume: percent / 100 }, transient);
  // Thanh trượt antd không báo lúc nhả chuột ngoài thanh, nên nghe pointerup trên cả cửa sổ.
  const startSliderDrag = () => {
    isDraggingSliderRef.current = true;
    onClipEditStart();
    window.addEventListener(
      'pointerup',
      () => {
        isDraggingSliderRef.current = false;
        onClipEditEnd();
      },
      { once: true },
    );
  };

  return (
    <aside className="properties-panel" aria-label="Thuộc tính">
      <div className="properties-heading">
        <span className="panel-kicker">{clipKindLabels[clip.kind]}</span>
        <strong className="properties-title">
          {clip.kind === 'text' ? clip.text?.content : media?.name}
        </strong>
      </div>

      {clip.kind === 'text' && clip.text ? (
        <TextStyleFields
          text={clip.text}
          onChange={setText}
          onContentChange={setTextContent}
          onContentEditEnd={onClipEditEnd}
        />
      ) : null}

      {clip.kind === 'audio' ? null : (
        <section className="properties-section" aria-label={isMedia ? 'Hình' : 'Vị trí'}>
          <SectionHeading
            title={isMedia ? 'Hình' : 'Vị trí'}
            resetLabel={isMedia ? 'Đặt lại hình' : 'Đặt lại vị trí'}
            isResetDisabled={isIdentityTransform(transform)}
            onReset={() => onClipChange({ transform: identityClipTransform }, false)}
          />
          {isMedia ? (
            <SliderNumberField
              label="Thu phóng"
              name="Thu phóng"
              value={Math.round(transform.scale * 100)}
              min={minimumScalePercent}
              max={maximumScalePercent}
              suffix="%"
              slider={{ max: maximumScaleSliderPercent }}
              onSliderPointerDown={startSliderDrag}
              onSliderChange={(value) => setScale(value, isDraggingSliderRef.current)}
              onNumberChange={(value) => setScale(value, false)}
            />
          ) : null}
          <div className="properties-field">
            {isMedia ? <span>Vị trí</span> : null}
            <div className="properties-row">
              <CommitNumberInput
                suffix="X"
                aria-label="Vị trí X"
                value={pixels.x}
                onCommit={(value) => setPosition('x', value)}
              />
              <CommitNumberInput
                suffix="Y"
                aria-label="Vị trí Y"
                value={pixels.y}
                onCommit={(value) => setPosition('y', value)}
              />
            </div>
          </div>
          {isMedia ? (
            <>
              <SliderNumberField
                label="Xoay"
                name="Góc xoay"
                value={transform.rotation ?? 0}
                min={-maximumRotation}
                max={maximumRotation}
                suffix="°"
                slider={{
                  min: -180,
                  max: 180,
                  value: Math.max(-180, Math.min(180, transform.rotation ?? 0)),
                }}
                onSliderPointerDown={startSliderDrag}
                onSliderChange={(value) =>
                  setTransform({ rotation: value }, isDraggingSliderRef.current)
                }
                onNumberChange={(value) => setTransform({ rotation: value })}
              />
              <div className="properties-field">
                <span>Lật</span>
                <div className="properties-row">
                  {/* Tên biểu tượng theo hướng trục gương: trục dọc là lật ngang và ngược lại. */}
                  <Button
                    icon={<TrianglesCenterlineDashedVertical size={14} />}
                    type={transform.flipX ? 'primary' : 'default'}
                    aria-pressed={Boolean(transform.flipX)}
                    onClick={() => setTransform({ flipX: !transform.flipX })}
                  >
                    Ngang
                  </Button>
                  <Button
                    icon={<TrianglesCenterlineDashedHorizontal size={14} />}
                    type={transform.flipY ? 'primary' : 'default'}
                    aria-pressed={Boolean(transform.flipY)}
                    onClick={() => setTransform({ flipY: !transform.flipY })}
                  >
                    Dọc
                  </Button>
                </div>
              </div>
              <SliderNumberField
                label="Độ rõ"
                name="Độ rõ"
                value={Math.round((transform.opacity ?? 1) * 100)}
                min={0}
                max={100}
                suffix="%"
                onSliderPointerDown={startSliderDrag}
                onSliderChange={(value) => setOpacity(value, isDraggingSliderRef.current)}
                onNumberChange={(value) => setOpacity(value, false)}
              />
            </>
          ) : null}
        </section>
      )}

      {clip.kind === 'video' || clip.kind === 'audio' ? (
        <section className="properties-section" aria-label="Âm thanh">
          <SectionHeading title="Âm thanh" />
          <SliderNumberField
            label="Âm lượng"
            name="Âm lượng"
            value={Math.round(audio.volume * 100)}
            min={0}
            max={100}
            suffix="%"
            onSliderPointerDown={startSliderDrag}
            onSliderChange={(value) => setVolume(value, isDraggingSliderRef.current)}
            onNumberChange={(value) => setVolume(value, false)}
          />
          <div className="properties-row">
            <label className="properties-field">
              <span>Fade in</span>
              <CommitNumberInput
                min={0}
                max={maximumFade}
                step={fadeStepSeconds}
                precision={1}
                suffix="giây"
                value={audio.fadeIn}
                onCommit={(value) => setFade('fadeIn', value)}
              />
            </label>
            <label className="properties-field">
              <span>Fade out</span>
              <CommitNumberInput
                min={0}
                max={maximumFade}
                step={fadeStepSeconds}
                precision={1}
                suffix="giây"
                value={audio.fadeOut}
                onCommit={(value) => setFade('fadeOut', value)}
              />
            </label>
          </div>
          <span className="properties-hint">
            Fade tối đa {maximumFade.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} giây (10
            giây hoặc nửa độ dài clip).
          </span>
        </section>
      ) : null}

      {canChangeTimelineClipSpeed(clip) ? (
        <section className="properties-section" aria-label="Tốc độ">
          <SectionHeading
            title="Tốc độ"
            resetLabel="Về tốc độ 1×"
            isResetDisabled={speed === 1}
            onReset={() => onClipChange({ speed: 1 }, false)}
          />
          <SliderNumberField
            name="Tốc độ"
            value={speed}
            min={minimumClipSpeed}
            max={maximumClipSpeed}
            step={0.1}
            suffix="×"
            slider={{
              min: -1,
              max: 1,
              step: 0.01,
              marks: speedSliderMarks,
              value: Math.log10(speed),
              tooltip: { formatter: (value) => `${formatSpeed(speedFromSlider(value ?? 0))}×` },
            }}
            onSliderPointerDown={startSliderDrag}
            onSliderChange={(value) =>
              onClipChange({ speed: speedFromSlider(value) }, isDraggingSliderRef.current)
            }
            onNumberChange={(value) => onClipChange({ speed: value }, false)}
          />
          <span className="properties-hint">
            {speed === 1
              ? `Thời lượng ${formatTimelineTime(sourceDuration)}`
              : `Thời lượng ${formatTimelineTime(sourceDuration)} → ${formatTimelineTime(getTimelineClipDuration(clip))}`}
          </span>
        </section>
      ) : null}
    </aside>
  );
}

export function TextPanel({ onAddText }: { onAddText: () => void }) {
  return (
    <section className="media-library text-panel" aria-label="Văn bản">
      <div className="panel-heading">
        <h1>Văn bản</h1>
      </div>
      <ul className="media-list">
        <li>
          <button className="text-preset-card" type="button" onClick={onAddText}>
            <span className="text-preset-sample">Nhập chữ</span>
            <span className="text-preset-label">
              <Plus size={14} aria-hidden="true" />
              Thêm chữ
            </span>
          </button>
        </li>
      </ul>
      <p className="media-library-hint">
        Chữ được thêm tại vị trí playhead trên một track mới, dài 3 giây. Nháy đúp vào chữ trên
        khung xem trước để gõ lại; chọn chữ để đổi cỡ, màu và kéo vị trí.
      </p>
    </section>
  );
}
