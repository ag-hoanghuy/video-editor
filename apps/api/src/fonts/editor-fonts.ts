import { projectTextFonts, type ProjectTextFont } from '@ag-go-video-editor/shared';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

// Cả mã nguồn (src/fonts) lẫn bản build (dist/fonts) đều cách thư mục apps/api/fonts hai cấp.
export const editorFontsDirectory = join(__dirname, '..', '..', 'fonts');

export const editorFontFiles: ReadonlySet<string> = new Set(
  projectTextFonts.flatMap((font) => (font.bold ? [font.regular, font.bold] : [font.regular])),
);

/*
 * Font mặc định của chữ trong MP4 là Arial; máy chủ Docker dùng Liberation Sans (cùng kích thước chữ).
 * Chỉ cần tệp để đo độ rộng khi tự xuống dòng; không thấy tệp nào thì ước lượng.
 */
const defaultFontCandidates = [
  {
    regular: '/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf',
    bold: '/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf',
  },
  {
    regular: '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
    bold: '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  },
  { regular: 'C:/Windows/Fonts/arial.ttf', bold: 'C:/Windows/Fonts/arialbd.ttf' },
  { regular: '/Library/Fonts/Arial.ttf', bold: '/Library/Fonts/Arial Bold.ttf' },
];

export const defaultTextFontFamily = 'Arial';

export interface EditorFontFiles {
  family: string;
  regular: string | null;
  bold: string | null;
}

// Tệp font (thường, đậm) kèm giấy phép OFL của các font đã dùng, để đóng vào gói xuất.
export function getEditorFontPackageFiles(fontIds: readonly string[]): string[] {
  const files = projectTextFonts
    .filter((font) => fontIds.includes(font.id))
    .flatMap((font) => [
      font.regular,
      ...(font.bold ? [font.bold] : []),
      `${font.regular.slice(0, font.regular.indexOf('-'))}-OFL.txt`,
    ]);

  return files.map((file) => join(editorFontsDirectory, file));
}

// Đường dẫn tệp font (bản thường và đậm) dùng để đo và vẽ một kiểu chữ.
export function resolveEditorFontFiles(font: ProjectTextFont | undefined): EditorFontFiles {
  if (font) {
    return {
      family: font.family,
      regular: join(editorFontsDirectory, font.regular),
      bold: font.bold ? join(editorFontsDirectory, font.bold) : null,
    };
  }

  const found = defaultFontCandidates.find((candidate) => existsSync(candidate.regular));
  return {
    family: defaultTextFontFamily,
    regular: found?.regular ?? null,
    bold: found && existsSync(found.bold) ? found.bold : null,
  };
}
