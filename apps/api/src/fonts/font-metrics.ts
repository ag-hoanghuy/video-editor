import { readFileSync } from 'node:fs';

/*
 * Đọc độ rộng ký tự từ tệp TTF (bảng cmap, hmtx) để tự xuống dòng chữ giống phần xem trước, không cần
 * thư viện font. Bỏ qua kerning nên độ rộng có thể lệch vài phần trăm so với trình duyệt.
 */
export interface FontMetrics {
  // Cỡ chữ libass = (usWinAscent + usWinDescent) của OS/2; đổi từ cỡ CSS sang \fs nhân với số này.
  assSizePerEm: number;
  // Độ rộng chuỗi tính theo em (1 em = cỡ chữ).
  measure(text: string): number;
}

const cache = new Map<string, FontMetrics>();

// Font không đọc được thì ước lượng mỗi ký tự rộng 0,55 em và cỡ libass như Arial.
export const fallbackFontMetrics: FontMetrics = {
  assSizePerEm: 2288 / 2048,
  measure: (text) => [...text].length * 0.55,
};

function readTables(data: Buffer): Map<string, number> {
  const tables = new Map<string, number>();
  const count = data.readUInt16BE(4);

  for (let index = 0; index < count; index += 1) {
    const record = 12 + index * 16;
    tables.set(data.toString('latin1', record, record + 4), data.readUInt32BE(record + 8));
  }

  return tables;
}

// Ưu tiên bảng Unicode đầy đủ (định dạng 12), sau đó tới BMP (định dạng 4).
function createGlyphLookup(data: Buffer, cmap: number): (codePoint: number) => number {
  const count = data.readUInt16BE(cmap + 2);
  const subtables = Array.from({ length: count }, (_, index) => {
    const record = cmap + 4 + index * 8;
    const offset = cmap + data.readUInt32BE(record + 4);
    return { platform: data.readUInt16BE(record), offset, format: data.readUInt16BE(offset) };
  }).filter((table) => table.platform === 3 || table.platform === 0);
  const format12 = subtables.find((table) => table.format === 12);

  if (format12) {
    const groups = data.readUInt32BE(format12.offset + 12);
    return (codePoint) => {
      for (let index = 0; index < groups; index += 1) {
        const group = format12.offset + 16 + index * 12;

        if (codePoint >= data.readUInt32BE(group) && codePoint <= data.readUInt32BE(group + 4)) {
          return data.readUInt32BE(group + 8) + codePoint - data.readUInt32BE(group);
        }
      }

      return 0;
    };
  }

  const format4 = subtables.find((table) => table.format === 4);

  if (!format4) {
    return () => 0;
  }

  const segments = data.readUInt16BE(format4.offset + 6) / 2;
  const endCodes = format4.offset + 14;
  const startCodes = endCodes + segments * 2 + 2;
  const deltas = startCodes + segments * 2;
  const rangeOffsets = deltas + segments * 2;

  return (codePoint) => {
    for (let index = 0; index < segments; index += 1) {
      if (codePoint > data.readUInt16BE(endCodes + index * 2)) {
        continue;
      }

      const start = data.readUInt16BE(startCodes + index * 2);

      if (codePoint < start) {
        return 0;
      }

      const delta = data.readInt16BE(deltas + index * 2);
      const rangeOffset = data.readUInt16BE(rangeOffsets + index * 2);

      if (rangeOffset === 0) {
        return (codePoint + delta) & 0xffff;
      }

      const glyph = data.readUInt16BE(
        rangeOffsets + index * 2 + rangeOffset + (codePoint - start) * 2,
      );
      return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
    }

    return 0;
  };
}

function parseFontMetrics(data: Buffer): FontMetrics {
  const tables = readTables(data);
  const head = tables.get('head');
  const hhea = tables.get('hhea');
  const hmtx = tables.get('hmtx');
  const cmap = tables.get('cmap');
  const os2 = tables.get('OS/2');

  if (head === undefined || hhea === undefined || hmtx === undefined || cmap === undefined) {
    return fallbackFontMetrics;
  }

  const unitsPerEm = data.readUInt16BE(head + 18);
  const metricCount = data.readUInt16BE(hhea + 34);
  const glyphFor = createGlyphLookup(data, cmap);
  const advance = (glyph: number) =>
    data.readUInt16BE(hmtx + Math.min(glyph, metricCount - 1) * 4) / unitsPerEm;
  const assSizePerEm =
    os2 === undefined
      ? fallbackFontMetrics.assSizePerEm
      : (data.readUInt16BE(os2 + 74) + data.readUInt16BE(os2 + 76)) / unitsPerEm;
  const widths = new Map<number, number>();

  return {
    assSizePerEm,
    measure: (text) => {
      let width = 0;

      for (const character of text.normalize('NFC')) {
        const codePoint = character.codePointAt(0) ?? 0;
        let characterWidth = widths.get(codePoint);

        if (characterWidth === undefined) {
          characterWidth = advance(glyphFor(codePoint));
          widths.set(codePoint, characterWidth);
        }

        width += characterWidth;
      }

      return width;
    },
  };
}

export function loadFontMetrics(file: string | null): FontMetrics {
  if (!file) {
    return fallbackFontMetrics;
  }

  let metrics = cache.get(file);

  if (!metrics) {
    try {
      metrics = parseFontMetrics(readFileSync(file));
    } catch {
      metrics = fallbackFontMetrics;
    }

    cache.set(file, metrics);
  }

  return metrics;
}
