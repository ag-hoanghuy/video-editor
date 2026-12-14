import type { ProjectExportPackageResponse } from '@ag-go-video-editor/shared';
import { Uint8ArrayReader, ZipWriter } from '@zip.js/zip.js';

export interface PackageProgress {
  mediaIndex: number;
  mediaCount: number;
  writtenBytes: number;
  totalBytes: number;
}

interface WritePackageOptions {
  signal: AbortSignal;
  onProgress: (progress: PackageProgress) => void;
  fetchMedia?: typeof fetch;
}

type SaveFilePicker = (options: {
  suggestedName: string;
  types: Array<{ description: string; accept: Record<string, string[]> }>;
}) => Promise<FileSystemFileHandle>;

// Thông báo lỗi tiếng Việt dành cho người dùng; lỗi khác (của zip.js, ổ đĩa) hiện bằng câu chung.
export class PackageExportError extends Error {}

// Báo tiến độ theo từng MB để không cập nhật giao diện hàng chục nghìn lần với gói vài GB.
const progressStepBytes = 1024 * 1024;

function getSaveFilePicker(): SaveFilePicker | null {
  const picker = (window as Window & { showSaveFilePicker?: SaveFilePicker }).showSaveFilePicker;
  return typeof picker === 'function' ? picker.bind(window) : null;
}

// Chrome/Edge trên máy tính ghi được thẳng xuống ổ; Firefox/Safari dùng ZIP do máy chủ ghép.
export function canSavePackageDirectly(): boolean {
  return typeof window !== 'undefined' && getSaveFilePicker() !== null;
}

export function toPackageFileName(projectName: string, suffix: string): string {
  const name = projectName.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Du_an';
  return `${name}${suffix}.zip`;
}

// Phải gọi ngay trong thao tác bấm của người dùng; trả về null khi người dùng đóng hộp thoại.
export async function pickPackageFile(suggestedName: string): Promise<FileSystemFileHandle | null> {
  const picker = getSaveFilePicker();

  if (!picker) {
    return null;
  }

  try {
    return await picker({
      suggestedName,
      types: [{ description: 'Tệp ZIP', accept: { 'application/zip': ['.zip'] } }],
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return null;
    }

    throw error;
  }
}

// Hộp thoại lưu tạo sẵn tệp rỗng; xuất lỗi thì xóa tệp đó, nhưng không xóa tệp cũ có dữ liệu người dùng chọn ghi đè.
export async function discardEmptyPackageFile(handle: FileSystemFileHandle): Promise<void> {
  try {
    if ((await handle.getFile()).size === 0) {
      await (handle as FileSystemFileHandle & { remove?: () => Promise<void> }).remove?.();
    }
  } catch {
    // Không xóa được thì để lại tệp rỗng; người dùng tự xóa.
  }
}

function decodeBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

function getMediaName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

async function openMedia(
  item: ProjectExportPackageResponse['media'][number],
  fetchMedia: typeof fetch,
  signal: AbortSignal,
): Promise<ReadableStream<Uint8Array>> {
  let response: Response;

  try {
    response = await fetchMedia(item.url, { signal });
  } catch (error) {
    if (signal.aborted) {
      throw error;
    }

    throw new PackageExportError(`Mất kết nối khi tải ${getMediaName(item.path)}.`);
  }

  if (!response.ok || !response.body) {
    throw new PackageExportError(`Không tải được ${getMediaName(item.path)} từ kho lưu trữ.`);
  }

  return response.body;
}

async function writeZip(
  exportPackage: ProjectExportPackageResponse,
  writable: WritableStream<Uint8Array>,
  { signal, onProgress, fetchMedia = fetch }: WritePackageOptions,
): Promise<void> {
  const zipWriter = new ZipWriter(writable, { useWebWorkers: false });
  const mediaCount = exportPackage.media.length;
  const totalBytes = exportPackage.media.reduce((sum, item) => sum + item.sizeBytes, 0);
  let writtenBytes = 0;
  let reportedBytes = 0;

  for (const file of exportPackage.files) {
    await zipWriter.add(file.path, new Uint8ArrayReader(decodeBase64(file.contentBase64)), {
      signal,
    });
  }

  for (const [index, item] of exportPackage.media.entries()) {
    const mediaIndex = index + 1;
    onProgress({ mediaIndex, mediaCount, writtenBytes, totalBytes });
    const counted = (await openMedia(item, fetchMedia, signal)).pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          writtenBytes += chunk.byteLength;

          if (writtenBytes - reportedBytes >= progressStepBytes) {
            reportedBytes = writtenBytes;
            onProgress({ mediaIndex, mediaCount, writtenBytes, totalBytes });
          }

          controller.enqueue(chunk);
        },
      }),
    );

    // Video/ảnh đã nén sẵn nên lưu nguyên; khai báo dung lượng để chỉ dùng ZIP64 khi tệp trên 4 GB.
    await zipWriter.add(item.path, counted, { level: 0, uncompressedSize: item.sizeBytes, signal });
  }

  await zipWriter.close();
  onProgress({ mediaIndex: mediaCount, mediaCount, writtenBytes, totalBytes });
}

/*
 * Ghép ZIP qua một luồng trung gian rồi đổ vào tệp đích: hủy hoặc lỗi thì hủy luồng đích,
 * nhờ vậy trình duyệt bỏ tệp tạm thay vì để lại một ZIP hỏng.
 */
export async function writeExportPackage(
  exportPackage: ProjectExportPackageResponse,
  destination: WritableStream<Uint8Array>,
  options: WritePackageOptions,
): Promise<void> {
  const pipe = new TransformStream<Uint8Array, Uint8Array>();
  const stopped = new AbortController();
  const stop = () => stopped.abort(options.signal.reason);
  options.signal.addEventListener('abort', stop, { once: true });
  const piping = pipe.readable.pipeTo(destination, { signal: stopped.signal });
  // Lỗi của luồng đích được đọc ở dưới; bắt trước để không thành lỗi chưa xử lý.
  piping.catch(() => undefined);

  try {
    await writeZip(exportPackage, pipe.writable, options);
    await piping;
  } catch (error) {
    stopped.abort(error);
    await piping.catch(() => undefined);
    throw error instanceof PackageExportError || options.signal.aborted
      ? error
      : new PackageExportError('Không ghi được gói xuất xuống máy.', { cause: error });
  } finally {
    options.signal.removeEventListener('abort', stop);
  }
}
