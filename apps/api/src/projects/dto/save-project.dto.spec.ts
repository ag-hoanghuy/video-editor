import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { SaveProjectDto } from './save-project.dto';

// Cùng tùy chọn với ValidationPipe toàn cục trong main.ts.
function errorsOf(clip: Record<string, unknown>): string[] {
  const dto = plainToInstance(SaveProjectDto, {
    version: 1,
    name: 'Dự án',
    timeline: {
      tracks: [
        {
          id: 'main',
          muted: false,
          clips: [
            {
              id: 'a',
              kind: 'video',
              assetId: '8a199cbc-55ae-4d41-8d14-84c67c0c7fc6',
              start: 0,
              trimStart: 0,
              trimEnd: 4,
              ...clip,
            },
          ],
        },
      ],
    },
  });
  const collect = (errors: ReturnType<typeof validateSync>): string[] =>
    errors.flatMap((error) => [
      ...Object.values(error.constraints ?? {}),
      ...collect(error.children ?? []),
    ]);

  return collect(validateSync(dto, { whitelist: true, forbidNonWhitelisted: true }));
}

describe('SaveProjectDto', () => {
  it('nhận chuyển cảnh và kiểu chữ hợp lệ', () => {
    expect(errorsOf({ transition: { type: 'zoom', duration: 0.5 } })).toEqual([]);
    expect(
      errorsOf({
        kind: 'text',
        assetId: undefined,
        text: {
          content: 'Chào',
          size: 10,
          color: '#FFFFFF',
          bold: false,
          font: 'montserrat',
          italic: true,
          underline: true,
          align: 'right',
          textCase: 'title',
          lineHeight: 1.5,
          strokeColor: '#000000',
          strokeWidth: 0.12,
          backgroundColor: '#7C3AED',
          shadow: true,
        },
      }),
    ).toEqual([]);
  });

  it('từ chối loại chuyển cảnh lạ, chuyển cảnh quá ngắn và trường thừa', () => {
    expect(errorsOf({ transition: { type: 'spin', duration: 0.5 } })).toContain(
      'Loại chuyển cảnh không có trong danh sách.',
    );
    expect(errorsOf({ transition: { type: 'dissolve', duration: 0.05 } })).toContain(
      'Chuyển cảnh ngắn nhất 0,1 giây.',
    );
    expect(errorsOf({ transition: { type: 'dissolve', duration: 1, path: 'x' } })).toContain(
      'property path should not exist',
    );
  });

  it('từ chối font ngoài danh sách và màu viền sai dạng', () => {
    const text = { content: 'Chào', size: 10, color: '#FFFFFF', bold: false };

    expect(errorsOf({ kind: 'text', text: { ...text, font: 'comic-sans' } })).toContain(
      'Font chữ không có trong danh sách.',
    );
    expect(errorsOf({ kind: 'text', text: { ...text, strokeColor: 'red' } })).toContain(
      'Màu viền phải có dạng #RRGGBB.',
    );
  });
});
