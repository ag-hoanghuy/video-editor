import type {
  AssetResponse,
  AssetUploadPartUrlsResponse,
  AssetUploadSessionResponse,
  CreateAssetUploadSessionRequest,
  CreateAssetUploadUrlRequest,
  CreateAssetUploadUrlResponse,
  GetAssetPlaybackUrlResponse,
  ListAssetsResponse,
  VideoContentType,
} from '@ag-go-video-editor/shared';
import { getApiErrorMessage, isRecord, requestApi } from './api-client';

const videoContentType: VideoContentType = 'video/mp4';

function isUploadUrlResponse(value: unknown): value is CreateAssetUploadUrlResponse {
  return (
    isRecord(value) &&
    typeof value.assetId === 'string' &&
    typeof value.objectKey === 'string' &&
    typeof value.uploadUrl === 'string' &&
    typeof value.expiresIn === 'number'
  );
}

function isPlaybackUrlResponse(value: unknown): value is GetAssetPlaybackUrlResponse {
  return (
    isRecord(value) &&
    typeof value.assetId === 'string' &&
    typeof value.playbackUrl === 'string' &&
    typeof value.expiresIn === 'number'
  );
}

export async function requestAssetUploadUrl(
  filename: string,
): Promise<CreateAssetUploadUrlResponse> {
  const requestBody: CreateAssetUploadUrlRequest = {
    filename,
    contentType: videoContentType,
  };
  const response = await requestApi(
    '/api/assets/upload-url',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    },
    'Không thể kết nối để chuẩn bị tải video nguồn.',
  );

  if (!response.ok) {
    const apiMessage = response.status < 500 ? getApiErrorMessage(response.body) : null;
    throw new Error(apiMessage ?? 'Không thể chuẩn bị tải video nguồn. Vui lòng thử lại.');
  }

  if (!isUploadUrlResponse(response.body)) {
    throw new Error('Không thể chuẩn bị tải video nguồn.');
  }

  return response.body;
}

export async function requestAssetPlaybackUrl(
  assetId: string,
  signal: AbortSignal,
): Promise<GetAssetPlaybackUrlResponse> {
  const response = await requestApi(
    `/api/assets/${encodeURIComponent(assetId)}/playback-url`,
    {
      signal,
    },
    'Không thể kết nối để chuẩn bị video xem trước.',
  );

  if (!response.ok) {
    const apiMessage = response.status < 500 ? getApiErrorMessage(response.body) : null;
    throw new Error(apiMessage ?? 'Không thể tải video xem trước. Vui lòng thử lại.');
  }

  if (!isPlaybackUrlResponse(response.body) || response.body.assetId !== assetId) {
    throw new Error('Không thể chuẩn bị video xem trước.');
  }

  return response.body;
}

function isNumberArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'number');
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || typeof value === 'number';
}

function isAssetResponse(value: unknown): value is AssetResponse {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    (value.kind === 'video' || value.kind === 'image' || value.kind === 'audio') &&
    typeof value.filename === 'string' &&
    typeof value.contentType === 'string' &&
    typeof value.sizeBytes === 'number' &&
    (value.status === 'uploading' || value.status === 'ready' || value.status === 'failed') &&
    isNullableNumber(value.durationSeconds) &&
    isNullableNumber(value.width) &&
    isNullableNumber(value.height) &&
    (value.contentUrl === null || typeof value.contentUrl === 'string') &&
    (value.thumbnailUrl === null || typeof value.thumbnailUrl === 'string') &&
    (value.previewUrl === null || typeof value.previewUrl === 'string') &&
    (value.proxyStatus === null ||
      value.proxyStatus === 'not_needed' ||
      value.proxyStatus === 'pending' ||
      value.proxyStatus === 'ready' ||
      value.proxyStatus === 'failed') &&
    Array.isArray(value.projectIds) &&
    value.projectIds.every((projectId) => typeof projectId === 'string')
  );
}

function isUploadSessionResponse(value: unknown): value is AssetUploadSessionResponse {
  return (
    isRecord(value) &&
    typeof value.assetId === 'string' &&
    (value.mode === 'single' || value.mode === 'multipart') &&
    typeof value.partSize === 'number' &&
    typeof value.partCount === 'number' &&
    isNumberArray(value.completedPartNumbers) &&
    (value.uploadUrl === null || typeof value.uploadUrl === 'string')
  );
}

function isUploadPartUrlsResponse(value: unknown): value is AssetUploadPartUrlsResponse {
  return (
    isRecord(value) &&
    Array.isArray(value.parts) &&
    value.parts.every(
      (part) =>
        isRecord(part) && typeof part.partNumber === 'number' && typeof part.uploadUrl === 'string',
    )
  );
}

async function requestAssetJson<T>(
  path: string,
  options: RequestInit,
  isExpected: (value: unknown) => value is T,
  failureMessage: string,
): Promise<T> {
  const response = await requestApi(
    path,
    options,
    'Không thể kết nối máy chủ. Hãy kiểm tra kết nối và thử lại.',
  );

  if (!response.ok) {
    const apiMessage = response.status < 500 ? getApiErrorMessage(response.body) : null;
    throw new Error(apiMessage ?? failureMessage);
  }

  if (!isExpected(response.body)) {
    throw new Error(failureMessage);
  }

  return response.body;
}

function jsonPost(body: unknown, signal?: AbortSignal): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  };
}

// Có projectId: thư viện của dự án; không có: mọi tệp đã tải lên (để lấy từ dự án khác).
export function listAssets(signal: AbortSignal, projectId?: string): Promise<ListAssetsResponse> {
  return requestAssetJson(
    projectId ? `/api/assets?projectId=${encodeURIComponent(projectId)}` : '/api/assets',
    { signal },
    (value): value is ListAssetsResponse =>
      isRecord(value) && Array.isArray(value.assets) && value.assets.every(isAssetResponse),
    'Không thể tải thư viện phương tiện.',
  );
}

export function createAssetUploadSession(
  request: CreateAssetUploadSessionRequest,
  signal: AbortSignal,
): Promise<AssetUploadSessionResponse> {
  return requestAssetJson(
    '/api/assets/upload-session',
    jsonPost(request, signal),
    isUploadSessionResponse,
    'Không thể bắt đầu tải tệp lên.',
  );
}

export function createAssetUploadPartUrls(
  assetId: string,
  partNumbers: number[],
  signal: AbortSignal,
): Promise<AssetUploadPartUrlsResponse> {
  return requestAssetJson(
    `/api/assets/${encodeURIComponent(assetId)}/upload-parts`,
    jsonPost({ partNumbers }, signal),
    isUploadPartUrlsResponse,
    'Không thể chuẩn bị tải các phần của tệp.',
  );
}

export function completeAssetUpload(assetId: string, signal: AbortSignal): Promise<AssetResponse> {
  return requestAssetJson(
    `/api/assets/${encodeURIComponent(assetId)}/complete`,
    { method: 'POST', signal },
    isAssetResponse,
    'Không thể hoàn tất tải tệp lên.',
  );
}

export async function addProjectAssets(projectId: string, assetIds: string[]): Promise<void> {
  const response = await requestApi(
    `/api/projects/${encodeURIComponent(projectId)}/assets`,
    jsonPost({ assetIds }),
    'Không thể kết nối máy chủ để thêm tệp.',
  );

  if (!response.ok) {
    throw new Error(getApiErrorMessage(response.body) ?? 'Không thể thêm tệp vào dự án.');
  }
}

// Gỡ tệp khỏi thư viện dự án; máy chủ tự xóa hẳn tệp khi không còn dự án nào giữ.
export async function removeProjectAsset(projectId: string, assetId: string): Promise<void> {
  const response = await requestApi(
    `/api/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}`,
    { method: 'DELETE' },
    'Không thể kết nối máy chủ để gỡ tệp.',
  );

  if (!response.ok && response.status !== 404) {
    throw new Error(getApiErrorMessage(response.body) ?? 'Không thể gỡ tệp khỏi dự án.');
  }
}

export async function deleteAsset(assetId: string): Promise<void> {
  const response = await requestApi(
    `/api/assets/${encodeURIComponent(assetId)}`,
    { method: 'DELETE' },
    'Không thể kết nối máy chủ để xóa tệp.',
  );

  if (!response.ok && response.status !== 404) {
    throw new Error(getApiErrorMessage(response.body) ?? 'Không thể xóa tệp khỏi thư viện.');
  }
}
