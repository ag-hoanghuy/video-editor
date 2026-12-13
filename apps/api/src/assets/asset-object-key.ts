const assetObjectPrefix = 'video-editor/assets';

export function createOriginalAssetObjectKey(assetId: string, extension = 'mp4'): string {
  return `${assetObjectPrefix}/${assetId}/original.${extension}`;
}

export function createThumbnailAssetObjectKey(assetId: string): string {
  return `${assetObjectPrefix}/${assetId}/thumbnail.jpg`;
}

export function createPreviewProxyAssetObjectKey(assetId: string): string {
  return `${assetObjectPrefix}/${assetId}/proxy.mp4`;
}
