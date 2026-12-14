import type { ProjectTextStyle } from '@ag-go-video-editor/shared';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveEditorFontFiles } from '../fonts/editor-fonts';
import { loadFontMetrics } from '../fonts/font-metrics';
import type { RenderTextLayer } from './render-plan';
import { buildTrackSubtitles, getSubtitleFontFiles, wrapTextLines } from './render-subtitles';

const canvas = { width: 1920, height: 1080 };

function layer(text: Partial<ProjectTextStyle>, x = 0.5, y = -0.6): RenderTextLayer {
  return {
    type: 'text',
    start: 61.234,
    duration: 2.5,
    text: { content: 'Xin chào', size: 10, color: '#FFCC00', bold: false, font: 'roboto', ...text },
    transform: { scale: 1, x, y },
  };
}

const events = (ass: string) => ass.split('\n').filter((line) => line.startsWith('Dialogue:'));
const tag = (event: string, name: string) => new RegExp(`\\\\${name}(-?[\\d.]+)`).exec(event)?.[1];
const position = (event: string) =>
  /\\pos\(([\d.-]+),([\d.-]+)\)/.exec(event)?.slice(1).map(Number) ?? [];
const roboto = loadFontMetrics(
  resolveEditorFontFiles({
    id: 'roboto',
    label: 'Roboto',
    family: 'Roboto',
    regular: 'Roboto-Regular.ttf',
    bold: 'Roboto-Bold.ttf',
  }).regular,
);

describe('buildTrackSubtitles', () => {
  it('tự xuống dòng (WrapStyle 2), mỗi dòng một sự kiện; giữ nguyên nội dung người dùng gõ', () => {
    const ass = buildTrackSubtitles([layer({ content: 'Xin chào {A}\\n\ndòng 2' })], canvas);
    const lines = events(ass);

    expect(ass).toContain('PlayResX: 1920\nPlayResY: 1080\nWrapStyle: 2');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('Dialogue: 1,0:01:01.23,0:01:03.73,Default,,0,0,0,,{\\an5');
    expect(lines[0]?.endsWith('}Xin chào \\{A\\}\\⁠n')).toBe(true);
    expect(lines[1]?.endsWith('}dòng 2')).toBe(true);
  });

  it('căn giữa: hai dòng cách nhau 1,2 cỡ chữ quanh tâm; cỡ libass theo chiều cao font', () => {
    const [first, second] = events(buildTrackSubtitles([layer({ content: 'một\nhai' })], canvas));
    // Cỡ 10 × 1080 / 108 = 100 px; tâm x = 960 + 0,5 × 960, y = 540 + 0,6 × 540; khối cao 240.
    expect(position(first!)).toEqual([1440, 804]);
    expect(position(second!)).toEqual([1440, 924]);
    expect(first).toContain('\\fnRoboto');
    expect(Number(tag(first!, 'fs'))).toBeCloseTo(100 * roboto.assSizePerEm, 1);
  });

  it('căn trái/phải neo mép khối chữ (rộng bằng dòng dài nhất), giãn dòng theo lineHeight', () => {
    const content = 'dòng dài hơn nhiều\nngắn';
    const width = roboto.measure('dòng dài hơn nhiều') * 100;
    const left = events(
      buildTrackSubtitles([layer({ content, align: 'left', lineHeight: 1.5 })], canvas),
    );
    const right = events(buildTrackSubtitles([layer({ content, align: 'right' })], canvas));

    expect(left[0]).toContain('\\an4');
    expect(position(left[0]!)[0]).toBeCloseTo(1440 - width / 2, 1);
    expect(position(left[1]!)[0]).toBeCloseTo(1440 - width / 2, 1);
    expect(position(left[1]!)[1]! - position(left[0]!)[1]!).toBeCloseTo(150, 1);
    expect(right[1]).toContain('\\an6');
    expect(position(right[1]!)[0]).toBeCloseTo(1440 + width / 2, 1);
  });

  it('đậm, nghiêng, gạch chân, viền, bóng đổ và kiểu chữ hoa', () => {
    const [event] = events(
      buildTrackSubtitles(
        [
          layer({
            content: 'xin chào',
            bold: true,
            italic: true,
            underline: true,
            strokeColor: '#112233',
            strokeWidth: 0.06,
            shadow: true,
            textCase: 'upper',
          }),
        ],
        canvas,
      ),
    );

    expect(event).toContain(
      '\\b1\\i1\\u1\\c&H00CCFF&\\bord6\\3c&H332211&\\shad6\\4c&H000000&\\4a&H66&',
    );
    expect(event?.endsWith('}XIN CHÀO')).toBe(true);
  });

  it('hộp nền là hình bo góc vẽ dưới chữ, rộng bằng khối chữ cộng lề', () => {
    const ass = buildTrackSubtitles([layer({ backgroundColor: '#7C3AED' })], canvas);
    const [box, text] = events(ass);
    const width = roboto.measure('Xin chào') * 100 + 2 * 0.3 * 100;

    expect(box).toMatch(
      /^Dialogue: 0,.*\{\\an7\\pos\([\d.]+,[\d.]+\)\\bord0\\shad0\\c&HED3A7C&\\p1\}m /,
    );
    expect(box).toContain(`l ${Number(width.toFixed(2))} `);
    expect(text).toMatch(/^Dialogue: 1,/);
  });

  it('font mặc định là Arial, màu sai định dạng về trắng; xuống dòng khi quá 90% bề rộng khung', () => {
    const [event] = events(
      buildTrackSubtitles([layer({ font: undefined, color: 'red' })], {
        width: 1080,
        height: 1920,
      }),
    );
    const long = 'Chữ rất dài '.repeat(20).trim();
    const lines = wrapTextLines(long, 1728, (value) => roboto.measure(value) * 100);

    expect(event).toContain('\\fnArial');
    expect(event).toContain('\\c&HFFFFFF&');
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((line) => roboto.measure(line) * 100 <= 1728)).toBe(true);
    expect(lines.join(' ')).toBe(long);
  });

  it('chỉ chép tệp font đi kèm (bản thường và đậm), font mặc định dùng font hệ thống', () => {
    const files = getSubtitleFontFiles([
      layer({}),
      layer({ font: 'pacifico' }),
      layer({ font: undefined }),
    ]);

    expect(files.map((file) => file.split(/[\\/]/).pop())).toEqual([
      'Roboto-Regular.ttf',
      'Roboto-Bold.ttf',
      'Pacifico-Regular.ttf',
    ]);
    expect(files.every(existsSync)).toBe(true);
  });
});
