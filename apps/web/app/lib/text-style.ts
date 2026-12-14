import {
  defaultTextLineHeight,
  textLayout,
  type ProjectTextStyle,
} from '@ag-go-video-editor/shared';
import type { CSSProperties } from 'react';
import { getTextFontStack } from './text-fonts';

// Phần kiểu chữ mà một kiểu cài sẵn đặt lại; trường không có nghĩa là bỏ (không viền, không nền...).
export type TextLook = Pick<
  ProjectTextStyle,
  'color' | 'strokeColor' | 'strokeWidth' | 'backgroundColor' | 'shadow'
>;

export interface TextPreset {
  id: string;
  label: string;
  look: TextLook;
}

const thinStroke = 0.06;
const thickStroke = 0.12;

export const textPresets: readonly TextPreset[] = [
  { id: 'none', label: 'Không kiểu', look: { color: '#FFFFFF' } },
  {
    id: 'black-box',
    label: 'Chữ trắng nền đen',
    look: { color: '#FFFFFF', backgroundColor: '#000000' },
  },
  {
    id: 'white-box',
    label: 'Chữ đen nền trắng',
    look: { color: '#000000', backgroundColor: '#FFFFFF' },
  },
  {
    id: 'outline',
    label: 'Viền đen',
    look: { color: '#FFFFFF', strokeColor: '#000000', strokeWidth: thinStroke },
  },
  {
    id: 'thick-outline',
    label: 'Viền đen dày',
    look: { color: '#FFFFFF', strokeColor: '#000000', strokeWidth: thickStroke, shadow: true },
  },
  { id: 'purple-box', label: 'Nền tím', look: { color: '#FFFFFF', backgroundColor: '#7C3AED' } },
  {
    id: 'yellow-box',
    label: 'Chữ đen nền vàng',
    look: { color: '#000000', backgroundColor: '#FFD600' },
  },
  {
    id: 'blue-outline',
    label: 'Chữ xanh viền trắng',
    look: { color: '#2F6BFF', strokeColor: '#FFFFFF', strokeWidth: thinStroke },
  },
  { id: 'shadow', label: 'Bóng đổ', look: { color: '#FFFFFF', shadow: true } },
  {
    id: 'green-box',
    label: 'Chữ xanh lá nền đen',
    look: { color: '#4ADE80', backgroundColor: '#000000' },
  },
  {
    id: 'pink-outline',
    label: 'Chữ hồng viền đen',
    look: { color: '#FF2D6F', strokeColor: '#000000', strokeWidth: thinStroke },
  },
  {
    id: 'green-outline',
    label: 'Chữ đen viền xanh lá',
    look: { color: '#000000', strokeColor: '#4ADE80', strokeWidth: thinStroke },
  },
];

// Áp một kiểu cài sẵn: thay hết phần màu, viền, nền, bóng; giữ nội dung, font và định dạng.
export function applyTextPreset(text: ProjectTextStyle, preset: TextPreset): ProjectTextStyle {
  return {
    ...text,
    color: preset.look.color,
    strokeColor: preset.look.strokeColor,
    strokeWidth: preset.look.strokeWidth,
    backgroundColor: preset.look.backgroundColor,
    shadow: preset.look.shadow,
  };
}

export function isTextPresetActive(text: ProjectTextStyle, preset: TextPreset): boolean {
  return (
    text.color.toUpperCase() === preset.look.color.toUpperCase() &&
    text.strokeColor === preset.look.strokeColor &&
    text.strokeWidth === preset.look.strokeWidth &&
    text.backgroundColor === preset.look.backgroundColor &&
    Boolean(text.shadow) === Boolean(preset.look.shadow)
  );
}

/*
 * CSS của khối chữ theo cỡ chữ (px). Viền dùng -webkit-text-stroke gấp đôi độ dày và vẽ viền trước
 * phần ruột (paint-order) để phần viền lộ ra ngoài đúng bằng \bord của libass trong MP4.
 */
export function getTextStyleProperties(
  text: Omit<ProjectTextStyle, 'content' | 'size'>,
  fontSize: number,
): CSSProperties {
  const stroke = text.strokeColor ? (text.strokeWidth ?? 0) * fontSize : 0;
  const shadow = textLayout.shadowOffset * fontSize;

  return {
    fontFamily: getTextFontStack(text.font),
    fontSize,
    fontWeight: text.bold ? 700 : 400,
    fontStyle: text.italic ? 'italic' : 'normal',
    textDecoration: text.underline ? 'underline' : 'none',
    textAlign: text.align ?? 'center',
    lineHeight: text.lineHeight ?? defaultTextLineHeight,
    color: text.color,
    ...(stroke > 0
      ? { WebkitTextStroke: `${stroke * 2}px ${text.strokeColor}`, paintOrder: 'stroke fill' }
      : {}),
    ...(text.shadow
      ? { textShadow: `${shadow}px ${shadow}px 0 rgb(0 0 0 / ${textLayout.shadowOpacity})` }
      : {}),
    ...(text.backgroundColor
      ? {
          background: text.backgroundColor,
          padding: `${textLayout.boxPaddingY * fontSize}px ${textLayout.boxPaddingX * fontSize}px`,
          borderRadius: textLayout.boxRadius * fontSize,
        }
      : {}),
  };
}
