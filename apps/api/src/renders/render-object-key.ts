const renderObjectPrefix = 'video-editor/renders';

export function createRenderOutputObjectKey(renderId: string): string {
  return `${renderObjectPrefix}/${renderId}/output.mp4`;
}
