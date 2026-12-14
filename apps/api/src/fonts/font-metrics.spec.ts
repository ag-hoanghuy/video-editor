import { projectTextFonts } from '@ag-go-video-editor/shared';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { editorFontFiles, editorFontsDirectory } from './editor-fonts';
import { fallbackFontMetrics, loadFontMetrics } from './font-metrics';

const fontFile = (name: string) => join(editorFontsDirectory, name);

describe('loadFontMetrics', () => {
  it('mọi font trong danh sách đều có tệp, đọc được bảng ký tự và chiều cao cho libass', () => {
    for (const file of editorFontFiles) {
      const metrics = loadFontMetrics(fontFile(file));

      expect(existsSync(fontFile(file))).toBe(true);
      expect(metrics).not.toBe(fallbackFontMetrics);
      expect(metrics.assSizePerEm).toBeGreaterThan(0.9);
      expect(metrics.measure('Tiếng Việt ệ ữ Đ')).toBeGreaterThan(5);
    }

    expect(projectTextFonts).toHaveLength(8);
  });

  it('độ rộng theo từng ký tự: W rộng hơn i, bản đậm rộng hơn bản thường, cộng dồn theo chuỗi', () => {
    const regular = loadFontMetrics(fontFile('Roboto-Regular.ttf'));
    const bold = loadFontMetrics(fontFile('Roboto-Bold.ttf'));

    expect(regular.measure('W')).toBeGreaterThan(regular.measure('i') * 2);
    expect(bold.measure('Xin chào')).toBeGreaterThan(regular.measure('Xin chào'));
    expect(regular.measure('ab')).toBeCloseTo(regular.measure('a') + regular.measure('b'), 6);
    // Chữ có dấu dựng sẵn (NFC) có bề rộng như chữ gốc trong Roboto.
    expect(regular.measure('ệ')).toBeCloseTo(regular.measure('e'), 2);
  });

  it('không có tệp hoặc tệp hỏng thì ước lượng thay vì báo lỗi', () => {
    expect(loadFontMetrics(null)).toBe(fallbackFontMetrics);
    expect(loadFontMetrics(fontFile('khong-co.ttf'))).toBe(fallbackFontMetrics);
    expect(loadFontMetrics(fontFile('Roboto-OFL.txt'))).toBe(fallbackFontMetrics);
  });
});
