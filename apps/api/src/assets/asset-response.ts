import type { AssetResponse } from '@ag-go-video-editor/shared';
import type { StorageService } from '../storage/storage.service';
import type { AssetEntity } from './entities/asset.entity';

export async function createAssetResponse(
  asset: AssetEntity,
  storageService: StorageService,
  projectIds: string[],
): Promise<AssetResponse> {
  const isReady = asset.status === 'ready';
  const signReadyObject = (objectKey: string | null) =>
    isReady && objectKey ? storageService.createPresignedContentUrl(objectKey) : null;
  const [contentUrl, thumbnailUrl, previewUrl] = await Promise.all([
    signReadyObject(asset.storageKey),
    signReadyObject(asset.thumbnailKey),
    signReadyObject(asset.proxyStatus === 'ready' ? asset.proxyKey : null),
  ]);

  return {
    id: asset.id,
    kind: asset.kind,
    filename: asset.filename,
    contentType: asset.contentType,
    sizeBytes: Number(asset.sizeBytes),
    status: asset.status,
    durationSeconds: asset.durationSeconds,
    width: asset.width,
    height: asset.height,
    videoCodec: asset.videoCodec,
    contentUrl,
    thumbnailUrl,
    previewUrl,
    proxyStatus: asset.proxyStatus,
    projectIds,
    createdAt: asset.createdAt.toISOString(),
  };
}
