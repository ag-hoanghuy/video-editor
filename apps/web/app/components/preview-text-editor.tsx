import { useEffect, useEffectEvent, useRef } from 'react';
import { getTextStyleProperties } from '../lib/text-style';
import type { TimelineClipTransform, TimelineTextStyle } from '../lib/timeline';
import { getTextFontSize } from '../lib/timeline-layers';

interface PreviewTextEditorProps {
  text: TimelineTextStyle;
  transform: TimelineClipTransform;
  frameHeight: number;
  onChange: (content: string) => void;
  onFinish: (content: string) => void;
}

const maximumTextLength = 500;
const textTransforms = {
  none: 'none',
  upper: 'uppercase',
  lower: 'lowercase',
  title: 'capitalize',
} as const;

// Ô nhập chữ đặt đúng chỗ của chữ trên khung; bản sao ẩn bên dưới giữ kích thước và chỗ xuống dòng.
export function PreviewTextEditor({
  text,
  transform,
  frameHeight,
  onChange,
  onFinish,
}: PreviewTextEditorProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const isFinishedRef = useRef(false);

  const finish = () => {
    if (!isFinishedRef.current && inputRef.current) {
      isFinishedRef.current = true;
      onFinish(inputRef.current.value);
    }
  };

  // Nhiều vùng kéo chặn mặc định của pointerdown nên ô nhập không tự mất focus; phải tự nghe bấm ra ngoài.
  const handleOutsidePointerDown = useEffectEvent((event: PointerEvent) => {
    if (event.target !== inputRef.current) {
      finish();
    }
  });

  useEffect(() => {
    const listener = (event: PointerEvent) => handleOutsidePointerDown(event);
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.select();
    window.addEventListener('pointerdown', listener, { capture: true });
    return () => window.removeEventListener('pointerdown', listener, { capture: true });
  }, []);

  return (
    <div
      className="timeline-layer-text preview-text-editor"
      style={{
        ...getTextStyleProperties(text, getTextFontSize(text.size, frameHeight)),
        left: `${50 + transform.x * 50}%`,
        top: `${50 - transform.y * 50}%`,
        textTransform: textTransforms[text.textCase ?? 'none'],
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <span className="preview-text-editor-sizer" aria-hidden="true">
        {`${text.content}\u200b`}
      </span>
      <textarea
        ref={inputRef}
        className="preview-text-editor-input"
        aria-label="Nhập chữ trên khung xem trước"
        maxLength={maximumTextLength}
        spellCheck={false}
        value={text.content}
        onBlur={finish}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            finish();
          }
        }}
      />
    </div>
  );
}
