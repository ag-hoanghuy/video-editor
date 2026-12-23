import {
  findProjectTextFont,
  projectTextFonts,
  type ProjectTextFont,
} from '@ag-go-video-editor/shared';
import { useEffect, useState } from 'react';
import { getApiUrl } from './api-client';

// Cùng font với MP4: máy chủ vẽ bằng Arial, hoặc Liberation Sans (cùng độ rộng chữ) trên Linux.
export const defaultTextFontStack = 'Arial, "Liberation Sans", sans-serif';

const loading = new Map<string, Promise<void>>();

export function getTextFontStack(fontId: string | undefined): string {
  const font = findProjectTextFont(fontId);
  return font ? `"${font.family}", ${defaultTextFontStack}` : defaultTextFontStack;
}

// Nạp font từ máy chủ (cùng tệp dùng để vẽ MP4) bằng FontFace; mỗi font chỉ nạp một lần.
export function loadTextFont(font: ProjectTextFont): Promise<void> {
  let promise = loading.get(font.id);

  if (!promise) {
    const faces = [
      new FontFace(font.family, `url(${getApiUrl(`/api/fonts/${font.regular}`)})`, {
        weight: '400',
      }),
      ...(font.bold
        ? [
            new FontFace(font.family, `url(${getApiUrl(`/api/fonts/${font.bold}`)})`, {
              weight: '700',
            }),
          ]
        : []),
    ];
    promise = Promise.all(faces.map((face) => face.load()))
      .then((loaded) => loaded.forEach((face) => document.fonts.add(face)))
      .catch(() => {
        // Lỗi mạng: lần sau thử lại, tạm hiện bằng font mặc định.
        loading.delete(font.id);
      });
    loading.set(font.id, promise);
  }

  return promise;
}

/*
 * Nạp các font đang dùng; trả về số tăng dần mỗi khi có font nạp xong để thành phần vẽ lại và đo lại
 * khung chữ bằng đúng font.
 */
export function useTextFonts(fontIds: readonly (string | undefined)[]): number {
  const [version, setVersion] = useState(0);
  const key = [...new Set(fontIds.filter(Boolean))].sort().join(',');

  useEffect(() => {
    let isActive = true;
    const fonts = key
      .split(',')
      .map((id) => findProjectTextFont(id))
      .filter((font): font is ProjectTextFont => font !== undefined);

    void Promise.all(fonts.map(loadTextFont)).then(() => {
      if (isActive && fonts.length > 0) {
        setVersion((value) => value + 1);
      }
    });

    return () => {
      isActive = false;
    };
  }, [key]);

  return version;
}

export function loadAllTextFonts(): Promise<void> {
  return Promise.all(projectTextFonts.map(loadTextFont)).then(() => undefined);
}
