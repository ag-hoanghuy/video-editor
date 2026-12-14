import type { AssetResponse, ProjectSummary } from '@ag-go-video-editor/shared';

export interface ProjectAssetGroup {
  project: ProjectSummary;
  assets: AssetResponse[];
}

// Tệp đã tải xong ở các dự án khác mà dự án này chưa có, xếp theo dự án (theo thứ tự danh sách dự án).
export function groupOtherProjectAssets(
  assets: readonly AssetResponse[],
  projects: readonly ProjectSummary[],
  projectId: string,
): ProjectAssetGroup[] {
  const available = assets.filter(
    (asset) => asset.status === 'ready' && !asset.projectIds.includes(projectId),
  );

  return projects
    .filter((project) => project.id !== projectId)
    .map((project) => ({
      project,
      assets: available.filter((asset) => asset.projectIds.includes(project.id)),
    }))
    .filter((group) => group.assets.length > 0);
}
