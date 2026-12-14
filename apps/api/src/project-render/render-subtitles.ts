import {
  applyProjectTextCase,
  defaultTextLineHeight,
  findProjectTextFont,
  textLayout,
  type ProjectCanvas,
  type ProjectTextStyle,
} from '@ag-go-video-editor/shared';
import { resolveEditorFontFiles } from '../fonts/editor-fonts';
import { loadFontMetrics, type FontMetrics } from '../fonts/font-metrics';
import type { RenderTextLayer } from './render-plan';

/*
 * Chữ được vẽ bằng libass (filter ass của ffmpeg). Máy chủ tự xuống dòng theo độ rộng đo từ tệp font
 * (cùng quy tắc với phần xem trước) rồi đặt từng dòng, vì ASS không có căn lề trong khối và giãn dòng.
 * Cỡ chữ web = size × (cao khung / 108) px, giống phần xem trước.
 */
const textSizeToCanvasHeightRatio = 1 / 108;

function formatNumber(value: number): string {
  return Number(value.toFixed(2)).toString();
}

// Thời điểm ASS dạng H:MM:SS.cc (phần trăm giây).
function formatAssTime(seconds: number): string {
  const centiseconds = Math.max(0, Math.round(seconds * 100));
  const hours = Math.floor(centiseconds / 360_000);
  const minutes = Math.floor((centiseconds % 360_000) / 6000);
  const wholeSeconds = Math.floor((centiseconds % 6000) / 100);
  const fraction = centiseconds % 100;
  const pad = (value: number) => String(value).padStart(2, '0');

  return `${hours}:${pad(minutes)}:${pad(wholeSeconds)}.${pad(fraction)}`;
}

// Màu ASS viết ngược &HBBGGRR&.
function toAssColor(color: string | undefined, fallback = 'ffffff'): string {
  const hex = color && /^#[0-9a-f]{6}$/i.test(color) ? color.slice(1) : fallback;
  return `&H${hex.slice(4, 6)}${hex.slice(2, 4)}${hex.slice(0, 2)}&`.toUpperCase();
}

/*
 * Giữ nguyên nội dung người dùng gõ: { } là khối lệnh ASS nên escape; chèn ký tự nối từ (U+2060) sau
 * dấu \ để "\n", "\N", "\h" không bị hiểu là lệnh.
 */
function escapeAssText(content: string): string {
  return content.replace(/\\/g, '\\⁠').replace(/[{}]/g, (brace) => `\\${brace}`);
}

// Xuống dòng như phần xem trước: giữ dòng người dùng gõ, ngắt theo từ khi quá bề rộng tối đa.
export function wrapTextLines(
  content: string,
  maxWidth: number,
  measure: (text: string) => number,
) {
  return content
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .flatMap((paragraph) => {
      const lines: string[] = [];
      let line = '';

      for (const word of paragraph.split(' ')) {
        const candidate = line ? `${line} ${word}` : word;

        if (line && measure(candidate) > maxWidth) {
          lines.push(line);
          line = word;
        } else {
          line = candidate;
        }
      }

      lines.push(line);
      return lines;
    });
}

interface TextFont {
  family: string;
  metrics: FontMetrics;
}

function textFont(text: ProjectTextStyle): TextFont {
  const files = resolveEditorFontFiles(findProjectTextFont(text.font));
  const regular = loadFontMetrics(files.regular);

  return {
    family: files.family,
    // libass đặt cỡ theo bản thường; đậm có tệp riêng thì đo theo tệp đậm.
    metrics: {
      assSizePerEm: regular.assSizePerEm,
      measure: text.bold && files.bold ? loadFontMetrics(files.bold).measure : regular.measure,
    },
  };
}

// Hộp bo góc bằng lệnh vẽ ASS (đơn vị pixel của khung), góc trên trái tại (0, 0).
function roundedBox(width: number, height: number, radius: number): string {
  const w = formatNumber(width);
  const h = formatNumber(height);
  const r = formatNumber(Math.min(radius, width / 2, height / 2));
  const wr = formatNumber(width - Number(r));
  const hr = formatNumber(height - Number(r));

  return `m ${r} 0 l ${wr} 0 b ${w} 0 ${w} 0 ${w} ${r} l ${w} ${hr} b ${w} ${h} ${w} ${h} ${wr} ${h} l ${r} ${h} b 0 ${h} 0 ${h} 0 ${hr} l 0 ${r} b 0 0 0 0 ${r} 0`;
}

function layerEvents(layer: RenderTextLayer, layerIndex: number, canvas: ProjectCanvas): string[] {
  const { text } = layer;
  const font = textFont(text);
  const fontPixels = text.size * canvas.height * textSizeToCanvasHeightRatio;
  const content = applyProjectTextCase(text.content, text.textCase);
  const measure = (value: string) => font.metrics.measure(value) * fontPixels;
  const lines = wrapTextLines(content, canvas.width * textLayout.maxWidthRatio, measure);
  const lineHeight = (text.lineHeight ?? defaultTextLineHeight) * fontPixels;
  const blockWidth = Math.max(...lines.map(measure));
  const blockHeight = lines.length * lineHeight;
  const centerX = canvas.width / 2 + (layer.transform.x * canvas.width) / 2;
  const centerY = canvas.height / 2 - (layer.transform.y * canvas.height) / 2;
  const align = text.align ?? 'center';
  const anchor = { left: 4, center: 5, right: 6 }[align];
  const lineX = {
    left: centerX - blockWidth / 2,
    center: centerX,
    right: centerX + blockWidth / 2,
  }[align];
  const time = `${formatAssTime(layer.start)},${formatAssTime(layer.start + layer.duration)}`;
  const strokePixels = text.strokeColor ? (text.strokeWidth ?? 0) * fontPixels : 0;
  const shadowPixels = text.shadow ? textLayout.shadowOffset * fontPixels : 0;
  const shadowAlpha = Math.round((1 - textLayout.shadowOpacity) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  const style = [
    `\\fn${font.family}`,
    `\\fs${formatNumber(fontPixels * font.metrics.assSizePerEm)}`,
    `\\b${text.bold ? 1 : 0}`,
    `\\i${text.italic ? 1 : 0}`,
    `\\u${text.underline ? 1 : 0}`,
    `\\c${toAssColor(text.color)}`,
    `\\bord${formatNumber(strokePixels)}`,
    ...(strokePixels > 0 ? [`\\3c${toAssColor(text.strokeColor, '000000')}`] : []),
    `\\shad${formatNumber(shadowPixels)}`,
    ...(shadowPixels > 0 ? [`\\4c&H000000&\\4a&H${shadowAlpha}&`] : []),
  ].join('');
  const events = lines.map((line, index) => {
    const lineY = centerY - blockHeight / 2 + (index + 0.5) * lineHeight;
    return `Dialogue: ${layerIndex * 2 + 1},${time},Default,,0,0,0,,{\\an${anchor}\\pos(${formatNumber(lineX)},${formatNumber(lineY)})${style}}${escapeAssText(line)}`;
  });

  if (!text.backgroundColor) {
    return events;
  }

  const boxWidth = blockWidth + 2 * textLayout.boxPaddingX * fontPixels;
  const boxHeight = blockHeight + 2 * textLayout.boxPaddingY * fontPixels;
  const box = `Dialogue: ${layerIndex * 2},${time},Default,,0,0,0,,{\\an7\\pos(${formatNumber(centerX - boxWidth / 2)},${formatNumber(centerY - boxHeight / 2)})\\bord0\\shad0\\c${toAssColor(text.backgroundColor, '000000')}\\p1}${roundedBox(boxWidth, boxHeight, textLayout.boxRadius * fontPixels)}{\\p0}`;

  return [box, ...events];
}

// Tệp font cần chép vào thư mục làm việc để libass tìm thấy (font mặc định là font hệ thống).
export function getSubtitleFontFiles(layers: RenderTextLayer[]): string[] {
  const files = layers.flatMap((layer) => {
    const font = findProjectTextFont(layer.text.font);

    if (!font) {
      return [];
    }

    const resolved = resolveEditorFontFiles(font);
    return [resolved.regular, resolved.bold].filter((file): file is string => file !== null);
  });

  return [...new Set(files)];
}

export function buildTrackSubtitles(layers: RenderTextLayer[], canvas: ProjectCanvas): string {
  // WrapStyle 2: không tự xuống dòng vì đã ngắt sẵn từng dòng.
  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${canvas.width}`,
    `PlayResY: ${canvas.height}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Default,Arial,48,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1',
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...layers.flatMap((layer, index) => layerEvents(layer, index, canvas)),
    '',
  ].join('\n');
}
