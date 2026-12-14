import type { AssetContentType, AssetResponse } from '@ag-go-video-editor/shared';
import {
  completeAssetUpload,
  createAssetUploadPartUrls,
  createAssetUploadSession,
} from './assets-api';
import { putBlobToUrl, StorageUploadError } from './video-upload';

const partConcurrency = 4;
const maximumPartAttempts = 4;
const partUrlBatchSize = 20;
const retryBaseDelayMs = 1000;
const missingPartUrlMessage = 'Không nhận được địa chỉ tải lên cho phần tệp.';

interface UploadPartQueueOptions {
  partNumbers: number[];
  concurrency: number;
  maximumAttempts: number;
  uploadPart: (partNumber: number) => Promise<void>;
  isRetryable: (error: unknown) => boolean;
  wait: (milliseconds: number, signal: AbortSignal) => Promise<void>;
  signal: AbortSignal;
}

export interface MediaUploadCallbacks {
  onSessionCreated: (assetId: string) => void;
  // savedBytes chỉ gồm các phần đã lưu xong trên kho; dừng giữa chừng thì phần đang tải bị bỏ.
  onProgress: (uploadedBytes: number, savedBytes: number) => void;
  onFinalizing: () => void;
}

function createAbortError(): DOMException {
  return new DOMException('Đã dừng tải lên.', 'AbortError');
}

export function waitWithSignal(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(createAbortError());
      return;
    }

    const timer = setTimeout(() => {
      signal.removeEventListener('abort', handleAbort);
      resolve();
    }, milliseconds);
    const handleAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };

    signal.addEventListener('abort', handleAbort, { once: true });
  });
}

// Chạy song song có giới hạn; mỗi phần lỗi mạng được thử lại riêng với độ trễ tăng dần.
export async function runUploadPartQueue(options: UploadPartQueueOptions): Promise<void> {
  const pending = [...options.partNumbers];

  const uploadWithRetry = async (partNumber: number) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await options.uploadPart(partNumber);
        return;
      } catch (error) {
        if (
          options.signal.aborted ||
          attempt >= options.maximumAttempts ||
          !options.isRetryable(error)
        ) {
          throw error;
        }

        await options.wait(retryBaseDelayMs * 2 ** (attempt - 1), options.signal);
      }
    }
  };

  const worker = async () => {
    for (let partNumber = pending.shift(); partNumber !== undefined; partNumber = pending.shift()) {
      if (options.signal.aborted) {
        throw createAbortError();
      }

      await uploadWithRetry(partNumber);
    }
  };

  await Promise.all(Array.from({ length: Math.min(options.concurrency, pending.length) }, worker));
}

export function createMediaFingerprint(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

function getPartRange(partNumber: number, partSize: number, fileSize: number) {
  const start = (partNumber - 1) * partSize;
  return { start, end: Math.min(start + partSize, fileSize) };
}

function isRetryableStorageError(error: unknown): boolean {
  return error instanceof StorageUploadError && error.retryable;
}

export async function uploadMediaFile(
  file: File,
  contentType: AssetContentType,
  projectId: string,
  callbacks: MediaUploadCallbacks,
  signal: AbortSignal,
): Promise<AssetResponse> {
  const session = await createAssetUploadSession(
    {
      filename: file.name,
      contentType,
      sizeBytes: file.size,
      fingerprint: createMediaFingerprint(file),
      projectId,
    },
    signal,
  );
  callbacks.onSessionCreated(session.assetId);

  if (session.mode === 'single' && session.uploadUrl) {
    const uploadUrl = session.uploadUrl;

    await runUploadPartQueue({
      partNumbers: [1],
      concurrency: 1,
      maximumAttempts: maximumPartAttempts,
      uploadPart: () =>
        putBlobToUrl(uploadUrl, file, {
          contentType,
          onProgress: (loadedBytes) => callbacks.onProgress(loadedBytes, 0),
          signal,
        }),
      isRetryable: isRetryableStorageError,
      wait: waitWithSignal,
      signal,
    });
  } else {
    await uploadMultipartFile(file, session.assetId, session, callbacks, signal);
  }

  callbacks.onFinalizing();
  return completeAssetUpload(session.assetId, signal);
}

async function uploadMultipartFile(
  file: File,
  assetId: string,
  layout: { partSize: number; partCount: number; completedPartNumbers: number[] },
  callbacks: MediaUploadCallbacks,
  signal: AbortSignal,
): Promise<void> {
  const completed = new Set(layout.completedPartNumbers);
  const partProgress = new Map<number, number>();
  let completedBytes = 0;

  for (const partNumber of completed) {
    const { start, end } = getPartRange(partNumber, layout.partSize, file.size);
    completedBytes += end - start;
  }

  const reportProgress = () => {
    let inFlightBytes = 0;
    partProgress.forEach((bytes) => (inFlightBytes += bytes));
    callbacks.onProgress(completedBytes + inFlightBytes, completedBytes);
  };
  const pendingPartNumbers = Array.from(
    { length: layout.partCount },
    (_, index) => index + 1,
  ).filter((partNumber) => !completed.has(partNumber));
  const partUrlRequests = new Map<number, Promise<string>>();

  // URL ký có hạn nên xin theo lô ngay trước khi cần; các worker chạy song song dùng chung một lô.
  const requestPartUrlBatch = (partNumber: number) => {
    const batchStart = pendingPartNumbers.indexOf(partNumber);
    const batch = pendingPartNumbers
      .slice(batchStart, batchStart + partUrlBatchSize)
      .filter((batchPartNumber) => !partUrlRequests.has(batchPartNumber));
    const response = createAssetUploadPartUrls(assetId, batch, signal);

    for (const batchPartNumber of batch) {
      const urlRequest = response.then((result) => {
        const part = result.parts.find((item) => item.partNumber === batchPartNumber);

        if (!part) {
          throw new Error(missingPartUrlMessage);
        }

        return part.uploadUrl;
      });

      void urlRequest.catch(() => undefined);
      partUrlRequests.set(batchPartNumber, urlRequest);
    }
  };

  const getPartUrl = (partNumber: number): Promise<string> => {
    if (!partUrlRequests.has(partNumber)) {
      requestPartUrlBatch(partNumber);
    }

    const urlRequest =
      partUrlRequests.get(partNumber) ?? Promise.reject(new Error(missingPartUrlMessage));
    // Lần thử lại phải xin URL mới vì URL cũ có thể đã hết hạn.
    partUrlRequests.delete(partNumber);
    return urlRequest;
  };

  reportProgress();
  await runUploadPartQueue({
    partNumbers: pendingPartNumbers,
    concurrency: partConcurrency,
    maximumAttempts: maximumPartAttempts,
    uploadPart: async (partNumber) => {
      const { start, end } = getPartRange(partNumber, layout.partSize, file.size);
      const uploadUrl = await getPartUrl(partNumber);

      try {
        await putBlobToUrl(uploadUrl, file.slice(start, end), {
          contentType: null,
          onProgress: (loadedBytes) => {
            partProgress.set(partNumber, loadedBytes);
            reportProgress();
          },
          signal,
        });
      } finally {
        partProgress.delete(partNumber);
      }

      completedBytes += end - start;
      reportProgress();
    },
    isRetryable: isRetryableStorageError,
    wait: waitWithSignal,
    signal,
  });
}
