import type { ProjectExportPackageResponse } from '@ag-go-video-editor/shared';
import { Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from '@zip.js/zip.js';
import { describe, expect, it } from 'vitest';
import {
  PackageExportError,
  toPackageFileName,
  writeExportPackage,
  type PackageProgress,
} from './project-export-package';

const guide = 'GÓI DỰNG CAPCUT\r\nCÁCH MỞ';
const videoBytes = new Uint8Array(3 * 1024 * 1024).map((_, index) => index % 251);

const exportPackage: ProjectExportPackageResponse = {
  fileName: 'Phim_thu-5cbf2d54.zip',
  files: [
    { path: 'HUONG-DAN.txt', contentBase64: Buffer.from(guide).toString('base64') },
    {
      path: 'Phim_thu-5cbf2d54/draft_content.json',
      contentBase64: Buffer.from('{"id":"draft"}').toString('base64'),
    },
  ],
  media: [
    {
      path: 'Phim_thu-5cbf2d54/media/clip-8a199cbc.mp4',
      url: 'https://r2.example.invalid/clip.mp4?signed',
      sizeBytes: videoBytes.length,
    },
  ],
};

function collectingDestination() {
  const chunks: Uint8Array[] = [];
  let abortReason: unknown = null;
  let closed = false;
  const destination = new WritableStream<Uint8Array>({
    write: (chunk) => {
      chunks.push(chunk.slice());
    },
    close: () => {
      closed = true;
    },
    abort: (reason) => {
      abortReason = reason ?? 'aborted';
    },
  });

  return {
    destination,
    bytes: () => new Uint8Array(Buffer.concat(chunks)),
    isClosed: () => closed,
    abortReason: () => abortReason,
  };
}

// R2 giả gửi tệp theo từng đoạn 256 KB như tải mạng thật.
function streamBytes(bytes: Uint8Array, pause?: Promise<void>): ReadableStream<Uint8Array> {
  let offset = 0;
  return new ReadableStream({
    async pull(controller) {
      if (offset >= bytes.length) {
        controller.close();
        return;
      }

      if (offset > 0 && pause) {
        await pause;
      }

      controller.enqueue(bytes.slice(offset, offset + 256 * 1024));
      offset += 256 * 1024;
    },
  });
}

async function readZip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const reader = new ZipReader(new Uint8ArrayReader(bytes), { useWebWorkers: false });
  const entries = new Map<string, Uint8Array>();

  for (const entry of await reader.getEntries()) {
    if (!entry.directory) {
      entries.set(entry.filename, await entry.getData(new Uint8ArrayWriter()));
    }
  }

  await reader.close();
  return entries;
}

describe('writeExportPackage', () => {
  it('ghép ZIP đúng đường dẫn, tệp nhỏ giải mã từ base64, media tải thẳng từ URL ký', async () => {
    const target = collectingDestination();
    const requested: string[] = [];
    const progress: PackageProgress[] = [];

    await writeExportPackage(exportPackage, target.destination, {
      signal: new AbortController().signal,
      onProgress: (value) => progress.push(value),
      fetchMedia: async (url) => {
        requested.push(String(url));
        return new Response(streamBytes(videoBytes));
      },
    });

    const entries = await readZip(target.bytes());
    expect([...entries.keys()]).toEqual([
      'HUONG-DAN.txt',
      'Phim_thu-5cbf2d54/draft_content.json',
      'Phim_thu-5cbf2d54/media/clip-8a199cbc.mp4',
    ]);
    expect(new TextDecoder().decode(entries.get('HUONG-DAN.txt'))).toBe(guide);
    // So bằng Buffer.equals: toEqual trên mảng 3 MB rất chậm.
    const media = entries.get('Phim_thu-5cbf2d54/media/clip-8a199cbc.mp4');
    expect(media && Buffer.from(media).equals(videoBytes)).toBe(true);
    expect(requested).toEqual(['https://r2.example.invalid/clip.mp4?signed']);
    expect(target.isClosed()).toBe(true);
    expect(progress[0]).toEqual({
      mediaIndex: 1,
      mediaCount: 1,
      writtenBytes: 0,
      totalBytes: videoBytes.length,
    });
    expect(progress.at(-1)?.writtenBytes).toBe(videoBytes.length);
    // 3 MB chỉ báo vài lần chứ không theo từng đoạn 256 KB.
    expect(progress.length).toBeLessThanOrEqual(5);
  });

  it('R2 trả lỗi: báo lỗi tiếng Việt và hủy tệp đích thay vì để lại ZIP hỏng', async () => {
    const target = collectingDestination();

    await expect(
      writeExportPackage(exportPackage, target.destination, {
        signal: new AbortController().signal,
        onProgress: () => undefined,
        fetchMedia: async () => new Response('Forbidden', { status: 403 }),
      }),
    ).rejects.toThrow(new PackageExportError('Không tải được clip-8a199cbc.mp4 từ kho lưu trữ.'));
    expect(target.abortReason()).not.toBeNull();
    expect(target.isClosed()).toBe(false);
  });

  it('người dùng hủy giữa chừng: dừng tải và hủy tệp đích', async () => {
    const target = collectingDestination();
    const cancelled = new AbortController();
    let resume = () => undefined as void;
    const pause = new Promise<void>((resolve) => (resume = resolve));

    const writing = writeExportPackage(exportPackage, target.destination, {
      signal: cancelled.signal,
      onProgress: () => undefined,
      fetchMedia: async () => new Response(streamBytes(videoBytes, pause)),
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    cancelled.abort();
    resume();

    await expect(writing).rejects.toBeDefined();
    expect(target.abortReason()).not.toBeNull();
    expect(target.isClosed()).toBe(false);
  });
});

describe('toPackageFileName', () => {
  it('giữ tên tiếng Việt, thay ký tự Windows không cho phép', () => {
    expect(toPackageFileName('Dự án 1', '')).toBe('Dự án 1.zip');
    expect(toPackageFileName('Phim: tập 1/2', '-Premiere')).toBe('Phim_ tập 1_2-Premiere.zip');
    expect(toPackageFileName('  ', '')).toBe('Du_an.zip');
  });
});
