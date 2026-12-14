import { applyProjectTextCase, type ProjectTextStyle } from '@ag-go-video-editor/shared';
import { describe, expect, it } from 'vitest';
import {
  applyTextPreset,
  getTextStyleProperties,
  isTextPresetActive,
  textPresets,
} from './text-style';

const text: ProjectTextStyle = {
  content: 'Xin chào',
  size: 10,
  color: '#FFFFFF',
  bold: true,
  font: 'montserrat',
  italic: true,
  align: 'left',
};
const preset = (id: string) => textPresets.find((item) => item.id === id)!;

describe('kiểu cài sẵn', () => {
  it('thay màu, viền, nền, bóng; giữ nội dung, font và định dạng', () => {
    const outlined = applyTextPreset({ ...text, backgroundColor: '#000000' }, preset('outline'));

    expect(outlined).toMatchObject({
      content: 'Xin chào',
      font: 'montserrat',
      italic: true,
      align: 'left',
      color: '#FFFFFF',
      strokeColor: '#000000',
      strokeWidth: 0.06,
      backgroundColor: undefined,
      shadow: undefined,
    });
    expect(isTextPresetActive(outlined, preset('outline'))).toBe(true);
    expect(isTextPresetActive(outlined, preset('thick-outline'))).toBe(false);
  });

  it('chữ chưa có kiểu nào ứng với "Không kiểu"; đổi màu chữ thì không còn khớp', () => {
    expect(isTextPresetActive(text, preset('none'))).toBe(true);
    expect(isTextPresetActive({ ...text, color: '#ff0000' }, preset('none'))).toBe(false);
  });
});

describe('CSS của khối chữ', () => {
  it('viền gấp đôi độ dày vẽ trước ruột, bóng và hộp nền theo cỡ chữ', () => {
    const style = getTextStyleProperties(
      {
        ...text,
        strokeColor: '#000000',
        strokeWidth: 0.1,
        shadow: true,
        backgroundColor: '#7C3AED',
      },
      50,
    );

    expect(style).toMatchObject({
      fontSize: 50,
      fontWeight: 700,
      fontStyle: 'italic',
      textAlign: 'left',
      lineHeight: 1.2,
      WebkitTextStroke: '10px #000000',
      paintOrder: 'stroke fill',
      textShadow: '3px 3px 0 rgb(0 0 0 / 0.6)',
      background: '#7C3AED',
      padding: '6px 15px',
      borderRadius: 7.5,
    });
    expect(String(style.fontFamily)).toContain('Montserrat');
  });
});

describe('kiểu chữ hoa tiếng Việt', () => {
  it('viết hoa, viết thường và hoa chữ đầu mỗi từ giữ đúng dấu', () => {
    expect(applyProjectTextCase('xin chào việt nam', 'upper')).toBe('XIN CHÀO VIỆT NAM');
    expect(applyProjectTextCase('ĐƯỜNG Ở ĐÂU', 'lower')).toBe('đường ở đâu');
    expect(applyProjectTextCase('đường về\nnhà ở đâu', 'title')).toBe('Đường Về\nNhà Ở Đâu');
    expect(applyProjectTextCase('giữ nguyên', 'none')).toBe('giữ nguyên');
  });
});
