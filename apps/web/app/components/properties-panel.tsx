import { Button, InputNumber, Slider } from 'antd';
import { FlipHorizontal2, FlipVertical2, Plus, RotateCcw } from 'lucide-react';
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
const speedSliderMarks = { [-1]: '0,1×', 0: '1×', 1: '10×' };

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
  const setPosition = (axis: 'x' | 'y', value: number | null) => {
    if (value === null) {
      return;
    }

    const next = fromCanvasPixels({ ...pixels, [axis]: value }, canvas);
    onClipChange({ transform: { ...transform, ...next } }, false);
  };
  const setText = (changes: Partial<TimelineTextStyle>) => {
    if (clip.text) {
      onClipChange({ text: { ...clip.text, ...changes } }, false);
    }
  };
  const audio = getClipAudioSettings(clip);
  const isMedia = clip.kind === 'video' || clip.kind === 'image';
  const setTransform = (changes: Partial<TimelineClipTransform>, transient = false) =>
    onClipChange({ transform: { ...transform, ...changes } }, transient);
  const setRotation = (value: number | null) => {
    if (value !== null) {
      setTransform({ rotation: Math.min(maximumRotation, Math.max(-maximumRotation, value)) });
    }
  };
  const maximumFade = getMaximumClipFade(clip);
  const speed = getTimelineClipSpeed(clip);
  const sourceDuration = Math.max(0, clip.trimEnd - clip.trimStart);
  const setFade = (edge: 'fadeIn' | 'fadeOut', value: number | null) => {
    if (value !== null) {
      onClipChange({ [edge]: Math.min(maximumFade, Math.max(0, value)) }, false);
    }
  };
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

      {clip.kind === 'audio' ? null : clip.kind === 'text' && clip.text ? (
        <TextStyleFields text={clip.text} onChange={setText} />
      ) : (
        <div className="properties-field">
          <span>Thu phóng ({Math.round(transform.scale * 100)}%)</span>
          <div onPointerDown={startSliderDrag}>
            <Slider
              min={5}
              max={400}
              step={1}
              value={Math.round(transform.scale * 100)}
              tooltip={{ formatter: (value) => `${value}%` }}
              onChange={(value) =>
                onClipChange(
                  { transform: { ...transform, scale: value / 100 } },
                  isDraggingSliderRef.current,
                )
              }
            />
          </div>
        </div>
      )}

      {clip.kind === 'audio' ? null : (
        <>
          <div className="properties-row">
            <label className="properties-field">
              <span>Vị trí X</span>
              <InputNumber
                className="properties-number"
                value={pixels.x}
                onChange={(value) => setPosition('x', value)}
              />
            </label>
            <label className="properties-field">
              <span>Vị trí Y</span>
              <InputNumber
                className="properties-number"
                value={pixels.y}
                onChange={(value) => setPosition('y', value)}
              />
            </label>
          </div>

          {isMedia ? (
            <>
              <div className="properties-field">
                <span>Xoay</span>
                <div className="properties-inline">
                  <div className="properties-inline-slider" onPointerDown={startSliderDrag}>
                    <Slider
                      min={-180}
                      max={180}
                      step={1}
                      value={Math.max(-180, Math.min(180, transform.rotation ?? 0))}
                      tooltip={{ formatter: (value) => `${value}°` }}
                      aria-label="Góc xoay"
                      onChange={(value) =>
                        setTransform({ rotation: value }, isDraggingSliderRef.current)
                      }
                    />
                  </div>
                  <InputNumber
                    className="properties-number properties-number-compact"
                    min={-maximumRotation}
                    max={maximumRotation}
                    step={1}
                    suffix="°"
                    value={transform.rotation ?? 0}
                    onChange={setRotation}
                  />
                </div>
              </div>
              <div className="properties-field">
                <span>Độ trong suốt ({Math.round((transform.opacity ?? 1) * 100)}%)</span>
                <div onPointerDown={startSliderDrag}>
                  <Slider
                    min={0}
                    max={100}
                    step={1}
                    value={Math.round((transform.opacity ?? 1) * 100)}
                    tooltip={{ formatter: (value) => `${value}%` }}
                    aria-label="Độ trong suốt"
                    onChange={(value) =>
                      setTransform({ opacity: value / 100 }, isDraggingSliderRef.current)
                    }
                  />
                </div>
              </div>
              <div className="properties-field">
                <span>Lật</span>
                <div className="properties-row">
                  <Button
                    icon={<FlipHorizontal2 size={14} />}
                    type={transform.flipX ? 'primary' : 'default'}
                    aria-pressed={Boolean(transform.flipX)}
                    onClick={() => setTransform({ flipX: !transform.flipX })}
                  >
                    Ngang
                  </Button>
                  <Button
                    icon={<FlipVertical2 size={14} />}
                    type={transform.flipY ? 'primary' : 'default'}
                    aria-pressed={Boolean(transform.flipY)}
                    onClick={() => setTransform({ flipY: !transform.flipY })}
                  >
                    Dọc
                  </Button>
                </div>
              </div>
            </>
          ) : null}

          <Button
            className="properties-reset"
            block
            icon={<RotateCcw size={14} />}
            disabled={isIdentityTransform(transform)}
            onClick={() => onClipChange({ transform: identityClipTransform }, false)}
          >
            {isMedia ? 'Đặt lại hình' : 'Đặt lại vị trí và kích thước'}
          </Button>
        </>
      )}

      {clip.kind === 'video' || clip.kind === 'audio' ? (
        <section className="properties-section" aria-label="Âm thanh">
          {clip.kind === 'video' ? <span className="panel-kicker">Âm thanh</span> : null}
          <div className="properties-field">
            <span>Âm lượng ({Math.round(audio.volume * 100)}%)</span>
            <div onPointerDown={startSliderDrag}>
              <Slider
                min={0}
                max={100}
                step={1}
                value={Math.round(audio.volume * 100)}
                tooltip={{ formatter: (value) => `${value}%` }}
                aria-label="Âm lượng"
                onChange={(value) =>
                  onClipChange({ volume: value / 100 }, isDraggingSliderRef.current)
                }
              />
            </div>
          </div>
          <div className="properties-row">
            <label className="properties-field">
              <span>Fade in</span>
              <InputNumber
                className="properties-number"
                min={0}
                max={maximumFade}
                step={fadeStepSeconds}
                precision={1}
                suffix="giây"
                value={audio.fadeIn}
                onChange={(value) => setFade('fadeIn', value)}
              />
            </label>
            <label className="properties-field">
              <span>Fade out</span>
              <InputNumber
                className="properties-number"
                min={0}
                max={maximumFade}
                step={fadeStepSeconds}
                precision={1}
                suffix="giây"
                value={audio.fadeOut}
                onChange={(value) => setFade('fadeOut', value)}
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
          <span className="panel-kicker">Tốc độ</span>
          <div className="properties-field">
            <span>Tốc độ ({formatSpeed(speed)}×)</span>
            <div className="properties-inline">
              <div className="properties-inline-slider" onPointerDown={startSliderDrag}>
                <Slider
                  min={-1}
                  max={1}
                  step={0.01}
                  marks={speedSliderMarks}
                  value={Math.log10(speed)}
                  tooltip={{ formatter: (value) => `${formatSpeed(speedFromSlider(value ?? 0))}×` }}
                  aria-label="Tốc độ"
                  onChange={(value) =>
                    onClipChange({ speed: speedFromSlider(value) }, isDraggingSliderRef.current)
                  }
                />
              </div>
              <InputNumber
                className="properties-number properties-number-compact"
                min={minimumClipSpeed}
                max={maximumClipSpeed}
                step={0.1}
                suffix="×"
                value={speed}
                aria-label="Hệ số tốc độ"
                onChange={(value) => {
                  if (value !== null) {
                    onClipChange({ speed: value }, false);
                  }
                }}
              />
            </div>
          </div>
          <span className="properties-hint">
            {speed === 1
              ? `Thời lượng ${formatTimelineTime(sourceDuration)}`
              : `Thời lượng ${formatTimelineTime(sourceDuration)} → ${formatTimelineTime(getTimelineClipDuration(clip))}`}
          </span>
          <Button
            className="properties-speed-reset"
            block
            icon={<RotateCcw size={14} />}
            disabled={speed === 1}
            onClick={() => onClipChange({ speed: 1 }, false)}
          >
            Về 1×
          </Button>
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
        Chữ được thêm tại vị trí playhead trên một track mới, dài 5 giây. Chọn chữ để sửa nội dung,
        cỡ chữ, màu và kéo vị trí trên khung xem trước.
      </p>
    </section>
  );
}
