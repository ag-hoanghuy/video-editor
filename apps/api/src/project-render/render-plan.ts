import {
  clampTransitionDuration,
  type ProjectCanvas,
  type ProjectClipTransform,
  type ProjectClipTransition,
  type ProjectTextStyle,
  type ProjectTimeline,
  type ProjectTimelineClip,
} from '@ag-go-video-editor/shared';
import type { AssetEntity } from '../assets/entities/asset.entity';
import { getClipAudioSettings, type ClipAudioSettings } from '../project-export/clip-audio';
import { getClipSpeed, getClipTimelineDuration } from '../project-export/clip-timing';

export class RenderPlanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RenderPlanError';
  }
}

// durationSeconds của video cho biết còn bao nhiêu nguồn hai đầu để chạy chuyển cảnh.
export type RenderSourceAsset = Pick<AssetEntity, 'id' | 'kind'> &
  Partial<Pick<AssetEntity, 'durationSeconds'>>;

export type RenderAudioSettings = ClipAudioSettings;

// duration là độ dài trên timeline; đoạn nguồn cần đọc dài duration × speed.
export interface RenderMediaLayer {
  type: 'media';
  assetId: string;
  kind: 'video' | 'image';
  start: number;
  duration: number;
  sourceStart: number;
  speed: number;
  transform: ProjectClipTransform;
  audio: RenderAudioSettings;
  // Chuyển cảnh sang lớp liền sau trên track chính (đã kẹp theo độ dài hai clip).
  transitionOut?: ProjectClipTransition;
  /*
   * Hình chạy thêm trước/sau clip (giây timeline) cho chuyển cảnh chồng hai clip; phần nguồn không đủ
   * thì đứng ở khung đầu/cuối (pad).
   */
  extension?: RenderLayerExtension;
}

export interface RenderLayerExtension {
  before: number;
  after: number;
  padBefore: number;
  padAfter: number;
}

export interface RenderAudioLayer {
  type: 'audio';
  assetId: string;
  start: number;
  duration: number;
  sourceStart: number;
  speed: number;
  audio: RenderAudioSettings;
}

export interface RenderTextLayer {
  type: 'text';
  start: number;
  duration: number;
  text: ProjectTextStyle;
  transform: ProjectClipTransform;
}

export interface RenderTrack {
  muted: boolean;
  layers: Array<RenderMediaLayer | RenderTextLayer | RenderAudioLayer>;
}

export interface RenderPlan {
  canvas: ProjectCanvas;
  // Màu nền '#RRGGBB' ở chỗ không có lớp hình nào phủ.
  background: string;
  fps: number;
  durationSeconds: number;
  assetIds: string[];
  // Track đầu nằm dưới cùng, giống thứ tự lớp trên web.
  tracks: RenderTrack[];
}

export const renderFps = 30;
const defaultCanvas: ProjectCanvas = { width: 1920, height: 1080 };
const defaultBackground = '#000000';
const identityTransform: ProjectClipTransform = { scale: 1, x: 0, y: 0 };
// Clip ngắn hơn một khung hình không hiện được nên bỏ qua.
const minimumLayerDuration = 1 / renderFps;

/*
 * Thu khung về cạnh ngắn tối đa maxShortSide (không phóng to), làm tròn số chẵn cho yuv420p.
 * Vị trí, cỡ lớp và cỡ chữ đều tính theo khung nên tự co theo.
 */
export function scaleRenderCanvas(canvas: ProjectCanvas, maxShortSide: number): ProjectCanvas {
  const factor = Math.min(1, maxShortSide / Math.min(canvas.width, canvas.height));
  const toEven = (value: number) => Math.max(2, Math.round((value * factor) / 2) * 2);

  return { width: toEven(canvas.width), height: toEven(canvas.height) };
}

// Mờ qua màu nối tiếp hai clip (không chồng hình) nên không cần chạy thêm nguồn.
export function isDipTransition(transition: ProjectClipTransition): boolean {
  return transition.type === 'fade-black' || transition.type === 'fade-white';
}

const adjacencyEpsilon = 0.0005;

function extend(
  layer: RenderMediaLayer,
  sourceDuration: number | null | undefined,
  edge: 'before' | 'after',
  seconds: number,
): void {
  const current = layer.extension ?? { before: 0, after: 0, padBefore: 0, padAfter: 0 };
  // Ảnh lặp được bao lâu cũng được; video chỉ còn phần nguồn trước điểm cắt đầu/sau điểm cắt cuối.
  const available =
    layer.kind === 'image'
      ? Number.POSITIVE_INFINITY
      : edge === 'before'
        ? layer.sourceStart / layer.speed
        : sourceDuration
          ? (sourceDuration - layer.sourceStart) / layer.speed - layer.duration
          : Number.POSITIVE_INFINITY;
  const pad = Math.max(0, seconds - Math.max(0, available));

  layer.extension =
    edge === 'before'
      ? { ...current, before: seconds, padBefore: pad }
      : { ...current, after: seconds, padAfter: pad };
}

/*
 * Chuyển cảnh chỉ giữ giữa hai lớp media liền nhau của track chính. Chuyển cảnh chồng hình cần clip
 * trước chạy thêm duration/2 sau điểm nối và clip sau bắt đầu sớm duration/2.
 */
function attachTransitions(
  layers: RenderTrack['layers'],
  clips: ReadonlyMap<RenderMediaLayer, ProjectTimelineClip>,
  assets: ReadonlyMap<string, RenderSourceAsset>,
): void {
  layers.forEach((layer, index) => {
    const next = layers[index + 1];
    const transition = layer.type === 'media' ? clips.get(layer)?.transition : undefined;

    if (
      layer.type !== 'media' ||
      next?.type !== 'media' ||
      !transition ||
      Math.abs(layer.start + layer.duration - next.start) > adjacencyEpsilon
    ) {
      return;
    }

    const duration = clampTransitionDuration(transition.duration, layer.duration, next.duration);

    if (duration === null) {
      return;
    }

    layer.transitionOut = { type: transition.type, duration };

    if (!isDipTransition(transition)) {
      extend(layer, assets.get(layer.assetId)?.durationSeconds, 'after', duration / 2);
      extend(next, assets.get(next.assetId)?.durationSeconds, 'before', duration / 2);
    }
  });
}

export function toRenderPlan(
  timeline: ProjectTimeline,
  assets: ReadonlyMap<string, RenderSourceAsset>,
  maxShortSide: number,
): RenderPlan {
  const assetIds = new Set<string>();
  const tracks = timeline.tracks.map((track, trackIndex): RenderTrack => {
    const layers: RenderTrack['layers'] = [];
    const clipByLayer = new Map<RenderMediaLayer, ProjectTimelineClip>();

    for (const clip of [...track.clips].sort((left, right) => left.start - right.start)) {
      const duration = getClipTimelineDuration(clip);
      const speed = getClipSpeed(clip);
      const transform = clip.transform ?? identityTransform;

      if (duration < minimumLayerDuration) {
        continue;
      }

      if (clip.kind === 'text') {
        if (clip.text?.content.trim()) {
          layers.push({ type: 'text', start: clip.start, duration, text: clip.text, transform });
        }

        continue;
      }

      const asset = clip.assetId ? assets.get(clip.assetId) : undefined;

      if (!asset) {
        throw new RenderPlanError(
          'Dự án dùng tệp đã bị xóa khỏi thư viện. Gỡ clip đó rồi xuất lại.',
        );
      }

      assetIds.add(asset.id);
      const audio = getClipAudioSettings(clip, duration);

      if (asset.kind === 'audio') {
        layers.push({
          type: 'audio',
          assetId: asset.id,
          start: clip.start,
          duration,
          sourceStart: clip.trimStart,
          speed,
          audio,
        });
        continue;
      }

      const layer: RenderMediaLayer = {
        type: 'media',
        assetId: asset.id,
        kind: asset.kind,
        start: clip.start,
        duration,
        sourceStart: asset.kind === 'video' ? clip.trimStart : 0,
        speed: asset.kind === 'video' ? speed : 1,
        transform,
        audio,
      };
      layers.push(layer);
      clipByLayer.set(layer, clip);
    }

    if (trackIndex === 0) {
      attachTransitions(layers, clipByLayer, assets);
    }

    return { muted: track.muted, layers };
  });
  const durationSeconds = Math.max(
    0,
    ...tracks.flatMap((track) => track.layers.map((layer) => layer.start + layer.duration)),
  );

  if (durationSeconds === 0) {
    throw new RenderPlanError('Dự án chưa có clip nào để xuất.');
  }

  return {
    canvas: scaleRenderCanvas(timeline.canvas ?? defaultCanvas, maxShortSide),
    background: timeline.background ?? defaultBackground,
    fps: renderFps,
    durationSeconds,
    assetIds: [...assetIds],
    tracks: tracks.filter((track) => track.layers.length > 0),
  };
}
