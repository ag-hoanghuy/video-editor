'use client';

import type { AssetContentType, AssetResponse } from '@ag-go-video-editor/shared';
import { useCallback, useEffect, useRef } from 'react';
import { deleteAsset } from '../lib/assets-api';
import type { MediaUploadState } from '../lib/local-media';
import { uploadMediaFile } from '../lib/media-upload';

export interface MediaUploadRequest {
  mediaId: string;
  file: File;
  contentType: AssetContentType;
  // Dự án nhận tệp vào thư viện.
  projectId: string;
}

export interface UseMediaUploadsOptions {
  onSessionCreated: (mediaId: string, assetId: string) => void;
  onUploadChange: (mediaId: string, upload: MediaUploadState) => void;
  onUploadCompleted: (mediaId: string, asset: AssetResponse) => void;
}

interface ActiveUpload {
  mediaId: string;
  assetId: string | null;
  controller: AbortController;
  stopReason: 'pause' | 'discard' | null;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function getUploadErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Không thể tải tệp lên.';
}

export function useMediaUploads(options: UseMediaUploadsOptions): {
  enqueueUpload: (request: MediaUploadRequest) => void;
  pauseUpload: (mediaId: string) => void;
  discardUpload: (mediaId: string) => void;
} {
  const optionsRef = useRef(options);
  const queueRef = useRef<MediaUploadRequest[]>([]);
  const activeUploadRef = useRef<ActiveUpload | null>(null);
  const isMountedRef = useRef(true);
  const isProcessingRef = useRef(false);

  useEffect(() => {
    optionsRef.current = options;
  });

  const uploadOne = useCallback(async (request: MediaUploadRequest) => {
    const activeUpload: ActiveUpload = {
      mediaId: request.mediaId,
      assetId: null,
      controller: new AbortController(),
      stopReason: null,
    };
    let reportedProgress = -1;
    let savedProgress = 0;
    activeUploadRef.current = activeUpload;

    const reportUpload = (upload: MediaUploadState) => {
      if (isMountedRef.current && activeUpload.stopReason !== 'discard') {
        optionsRef.current.onUploadChange(request.mediaId, upload);
      }
    };

    reportUpload({ status: 'uploading', progress: 0, errorMessage: null });
    reportedProgress = 0;

    try {
      const asset = await uploadMediaFile(
        request.file,
        request.contentType,
        request.projectId,
        {
          onSessionCreated: (assetId) => {
            activeUpload.assetId = assetId;

            if (isMountedRef.current && activeUpload.stopReason !== 'discard') {
              optionsRef.current.onSessionCreated(request.mediaId, assetId);
            }
          },
          onProgress: (uploadedBytes, savedBytes) => {
            const toPercent = (bytes: number) =>
              request.file.size > 0 ? Math.floor((bytes / request.file.size) * 100) : 100;
            const progress = toPercent(uploadedBytes);
            savedProgress = toPercent(savedBytes);

            if (progress !== reportedProgress) {
              reportedProgress = progress;
              reportUpload({ status: 'uploading', progress, errorMessage: null });
            }
          },
          onFinalizing: () =>
            reportUpload({ status: 'finalizing', progress: 100, errorMessage: null }),
        },
        activeUpload.controller.signal,
      );

      if (isMountedRef.current && activeUpload.stopReason !== 'discard') {
        optionsRef.current.onUploadCompleted(request.mediaId, asset);
      }
    } catch (error) {
      // Xóa đúng lúc phiên vừa tạo thì component chưa kịp biết assetId, nên hook tự dọn bản ghi dở.
      if (activeUpload.stopReason === 'discard' && activeUpload.assetId) {
        void deleteAsset(activeUpload.assetId).catch(() => undefined);
      }

      if (
        activeUpload.stopReason === 'pause' ||
        (isAbortError(error) && !activeUpload.stopReason)
      ) {
        reportUpload({
          status: 'paused',
          progress: savedProgress,
          errorMessage: null,
        });
      } else if (!activeUpload.stopReason) {
        reportUpload({
          status: 'failed',
          progress: savedProgress,
          errorMessage: getUploadErrorMessage(error),
        });
      }
    } finally {
      activeUploadRef.current = null;
    }
  }, []);

  // Tải lần lượt từng tệp để không chia băng thông; các phần trong một tệp vẫn chạy song song.
  const processQueue = useCallback(async () => {
    if (isProcessingRef.current) {
      return;
    }

    isProcessingRef.current = true;

    try {
      for (
        let request = queueRef.current.shift();
        request && isMountedRef.current;
        request = queueRef.current.shift()
      ) {
        await uploadOne(request);
      }
    } finally {
      isProcessingRef.current = false;
    }
  }, [uploadOne]);

  const enqueueUpload = useCallback(
    (request: MediaUploadRequest) => {
      queueRef.current.push(request);
      optionsRef.current.onUploadChange(request.mediaId, {
        status: 'queued',
        progress: 0,
        errorMessage: null,
      });
      void processQueue();
    },
    [processQueue],
  );

  const stopUpload = useCallback((mediaId: string, reason: 'pause' | 'discard') => {
    const queuedIndex = queueRef.current.findIndex((request) => request.mediaId === mediaId);

    if (queuedIndex !== -1) {
      queueRef.current.splice(queuedIndex, 1);

      if (reason === 'pause') {
        optionsRef.current.onUploadChange(mediaId, {
          status: 'paused',
          progress: 0,
          errorMessage: null,
        });
      }
    }

    const activeUpload = activeUploadRef.current;

    if (activeUpload?.mediaId === mediaId) {
      activeUpload.stopReason = reason;
      activeUpload.controller.abort();
    }
  }, []);

  const pauseUpload = useCallback((mediaId: string) => stopUpload(mediaId, 'pause'), [stopUpload]);
  const discardUpload = useCallback(
    (mediaId: string) => stopUpload(mediaId, 'discard'),
    [stopUpload],
  );

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
      queueRef.current = [];
      activeUploadRef.current?.controller.abort();
    };
  }, []);

  return { enqueueUpload, pauseUpload, discardUpload };
}
