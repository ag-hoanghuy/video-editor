import type { ProjectExportPackageResponse } from '@ag-go-video-editor/shared';
import { getApiErrorMessage, getApiUrl, isRecord, requestApi } from './api-client';

export type ProjectExportTarget = 'capcut' | 'premiere';

export const projectExportLabels: Record<ProjectExportTarget, string> = {
  capcut: 'CapCut',
  premiere: 'Premiere',
};

function getExportPath(projectId: string, target: ProjectExportTarget): string {
  return `/api/projects/${encodeURIComponent(projectId)}/export/${target}`;
}

function isExportPackage(value: unknown): value is ProjectExportPackageResponse {
  return (
    isRecord(value) &&
    typeof value.fileName === 'string' &&
    Array.isArray(value.files) &&
    value.files.every(
      (file) =>
        isRecord(file) && typeof file.path === 'string' && typeof file.contentBase64 === 'string',
    ) &&
    Array.isArray(value.media) &&
    value.media.every(
      (item) =>
        isRecord(item) &&
        typeof item.path === 'string' &&
        typeof item.url === 'string' &&
        typeof item.sizeBytes === 'number',
    )
  );
}

export async function checkProjectExport(
  projectId: string,
  target: ProjectExportTarget,
): Promise<void> {
  const label = projectExportLabels[target];
  const response = await requestApi(
    `${getExportPath(projectId, target)}/check`,
    { method: 'GET' },
    `Không thể kết nối máy chủ để xuất dự án sang ${label}.`,
  );

  if (!response.ok) {
    throw new Error(getApiErrorMessage(response.body) ?? `Không xuất được dự án sang ${label}.`);
  }
}

export async function getProjectExportPackage(
  projectId: string,
  target: ProjectExportTarget,
  signal: AbortSignal,
): Promise<ProjectExportPackageResponse> {
  const label = projectExportLabels[target];
  const response = await requestApi(
    `${getExportPath(projectId, target)}/package`,
    { method: 'GET', signal },
    `Không thể kết nối máy chủ để xuất dự án sang ${label}.`,
  );

  if (!response.ok) {
    throw new Error(getApiErrorMessage(response.body) ?? `Không xuất được dự án sang ${label}.`);
  }

  if (!isExportPackage(response.body)) {
    throw new Error(`Máy chủ trả về gói ${label} không hợp lệ.`);
  }

  return response.body;
}

// Để trình duyệt tự tải tệp ZIP (có thể vài GB) thay vì giữ cả tệp trong bộ nhớ trang.
export function startProjectDownload(projectId: string, target: ProjectExportTarget): void {
  const link = document.createElement('a');
  link.href = getApiUrl(getExportPath(projectId, target));
  link.download = '';
  document.body.append(link);
  link.click();
  link.remove();
}
