import {
  applyProjectTextCase,
  clampTransitionDuration,
  defaultTextLineHeight,
  type ProjectCanvas,
  type ProjectClipTransform,
  type ProjectTextStyle,
  type ProjectTimeline,
  type ProjectTimelineClip,
  type ProjectTransitionType,
} from '@ag-go-video-editor/shared';
import type { AssetEntity } from '../assets/entities/asset.entity';
import { getClipAudioSettings } from '../project-export/clip-audio';
import { getClipSpeed, getClipTimelineDuration } from '../project-export/clip-timing';
import { toExportMediaFile, toExportProjectName } from '../project-export/export-names';
import {
  CapcutExportError,
  type ClipLayout,
  type ClipTransition,
  type MediaClip,
  type TextClip,
  type TextFont,
  type Timeline,
  type TimelineAsset,
  type TimelineTrack,
} from './core';

export type CapcutSourceAsset = Pick<
  AssetEntity,
  'id' | 'kind' | 'filename' | 'width' | 'height' | 'durationSeconds'
>;

interface CapcutSourceProject {
  id: string;
  name: string;
  timeline: ProjectTimeline;
}

const capcutFps = 30;
const defaultCanvas: ProjectCanvas = { width: 1920, height: 1080 };
const toMs = (seconds: number): number => Math.round(seconds * 1000);

const classicCategory = { categoryId: '2037709433', categoryName: 'Classic' };
const searchCategory = { categoryId: '123456', categoryName: 'heycan_search_transition' };

// Hiệu ứng miễn phí gần nhất trong thư viện CapCut 9.9.0.4252 (lấy mẫu khi CapCut tự lưu draft).
const capcutTransitions: Record<ProjectTransitionType, Omit<ClipTransition, 'durationMs'>> = {
  dissolve: { name: 'Mix', effectId: '6724845717472416269', isOverlap: true, ...classicCategory },
  'fade-black': {
    name: 'Black Fade',
    effectId: '6724239388189921806',
    isOverlap: false,
    ...classicCategory,
  },
  'fade-white': {
    name: 'White Flash',
    effectId: '6724845376098013708',
    isOverlap: false,
    ...searchCategory,
  },
  slide: { name: 'Left', effectId: '6724227717195108867', isOverlap: false, ...searchCategory },
  wipe: { name: 'Right Wipe', effectId: '7622987687233948935', isOverlap: true, ...searchCategory },
  zoom: { name: 'Pull in', effectId: '6724226861666144779', isOverlap: false, ...searchCategory },
};

/*
 * Font cùng tên trong thư viện CapCut (CapCut bỏ qua font_path trỏ tới tệp TTF kèm gói, đã thử).
 * Be Vietnam Pro, Roboto, Lora không có bản tương ứng; Playfair Display của CapCut tải về nhưng không áp
 * được từ draft (đã thử trên 9.9.0.4252) nên các font này dùng font mặc định của CapCut.
 */
const capcutFonts: Partial<Record<string, TextFont>> = {
  montserrat: { resourceId: '7540633113777540353', title: 'Montserrat' },
  'dancing-script': { resourceId: '7548731491639889153', title: 'DancingScript' },
  bungee: { resourceId: '7533527101870214401', title: 'Bungee-Rg' },
  pacifico: { resourceId: '7533516517523115281', title: 'Pacifico-Rg' },
};

/*
 * Kiểu chữ: chữ hoa áp sẵn vào nội dung (nút Aa của CapCut làm hỏng chữ tiếng Việt). Giãn dòng quy
 * đổi gần đúng: CapCut mặc định 0,02 ứng với 1,2 lần cỡ chữ của web.
 */
function toTextStyle(text: ProjectTextStyle): Omit<TextClip, 'startMs' | 'durationMs' | 'layout'> {
  const font = text.font ? capcutFonts[text.font] : undefined;
  const lineHeight = text.lineHeight ?? defaultTextLineHeight;

  return {
    text: applyProjectTextCase(text.content, text.textCase),
    size: text.size,
    color: text.color.toUpperCase(),
    bold: text.bold,
    ...(text.italic ? { italic: true } : {}),
    ...(text.underline ? { underline: true } : {}),
    ...(text.align && text.align !== 'center' ? { align: text.align } : {}),
    ...(lineHeight !== defaultTextLineHeight
      ? { lineSpacing: Number((0.02 + lineHeight - defaultTextLineHeight).toFixed(3)) }
      : {}),
    ...(text.strokeColor && text.strokeWidth
      ? { stroke: { color: text.strokeColor.toUpperCase(), width: text.strokeWidth } }
      : {}),
    ...(text.backgroundColor ? { backgroundColor: text.backgroundColor.toUpperCase() } : {}),
    ...(text.shadow ? { shadow: true } : {}),
    ...(font ? { font } : {}),
  };
}

// Chuyển cảnh chỉ giữ giữa hai clip liền nhau của track chính, độ dài kẹp theo hai clip.
function attachTransitions(clips: MediaClip[], sources: readonly ProjectTimelineClip[]): void {
  clips.forEach((clip, index) => {
    const next = clips[index + 1];
    const transition = sources[index]?.transition;

    if (!next || !transition || clip.startMs + clip.durationMs !== next.startMs) {
      return;
    }

    const duration = clampTransitionDuration(
      transition.duration,
      clip.durationMs / 1000,
      next.durationMs / 1000,
    );

    if (duration !== null) {
      clip.transition = { ...capcutTransitions[transition.type], durationMs: toMs(duration) };
    }
  });
}

function toTimelineAsset(asset: CapcutSourceAsset): TimelineAsset {
  if (asset.kind === 'audio') {
    if (!asset.durationSeconds) {
      throw new CapcutExportError(`Tệp "${asset.filename}" chưa có thông tin thời lượng.`);
    }

    return {
      id: asset.id,
      type: 'audio',
      file: toExportMediaFile(asset),
      durationMs: asset.durationSeconds * 1000,
    };
  }

  if (!asset.width || !asset.height || (asset.kind === 'video' && !asset.durationSeconds)) {
    throw new CapcutExportError(
      `Tệp "${asset.filename}" chưa có đủ thông tin kích thước/thời lượng.`,
    );
  }

  return {
    id: asset.id,
    type: asset.kind,
    file: toExportMediaFile(asset),
    width: asset.width,
    height: asset.height,
    durationMs: asset.kind === 'video' ? (asset.durationSeconds ?? 0) * 1000 : undefined,
  };
}

interface ClipTiming {
  startMs: number;
  // Độ dài trên timeline; đoạn nguồn dài durationMs × speed.
  durationMs: number;
  sourceStartMs: number;
  speed: number;
}

/*
 * Làm tròn mili-giây có thể khiến hai clip liền nhau chồng 1ms; dời clip sau tới cuối clip trước (phần
 * nguồn bị bỏ đi bằng khoảng dời × tốc độ). Đoạn nguồn không được vượt quá độ dài tệp.
 */
function toClipTiming(
  clip: ProjectTimelineClip,
  previousEndMs: number,
  assetDurationMs: number | null,
): ClipTiming | null {
  const speed = getClipSpeed(clip);
  const rawStartMs = toMs(clip.start);
  const startMs = Math.max(rawStartMs, previousEndMs);
  const sourceStartMs = toMs(clip.trimStart) + Math.round((startMs - rawStartMs) * speed);
  let endMs = toMs(clip.start + getClipTimelineDuration(clip));

  if (assetDurationMs !== null) {
    endMs = Math.min(endMs, startMs + Math.floor((assetDurationMs - sourceStartMs) / speed));
  }

  const durationMs = endMs - startMs;
  return durationMs > 0 ? { startMs, durationMs, sourceStartMs, speed } : null;
}

// Chỉ ghi xoay, độ trong suốt, lật khi khác mặc định; core tự điền mặc định như bản đã kiểm.
function toClipLayout(transform: ProjectClipTransform | undefined): ClipLayout {
  const opacity = Math.min(Math.max(transform?.opacity ?? 1, 0), 1);

  return {
    scale: transform?.scale ?? 1,
    x: transform?.x ?? 0,
    y: transform?.y ?? 0,
    ...(transform?.rotation ? { rotation: transform.rotation } : {}),
    ...(opacity < 1 ? { alpha: opacity } : {}),
    ...(transform?.flipX ? { flipHorizontal: true } : {}),
    ...(transform?.flipY ? { flipVertical: true } : {}),
  };
}

// Track tắt tiếng giữ clip nhưng âm lượng 0 (CapCut hiện -∞ dB) để người dùng bật lại được.
function toClipAudio(
  clip: ProjectTimelineClip,
  durationMs: number,
  muted: boolean,
): Pick<MediaClip, 'volume' | 'fadeInMs' | 'fadeOutMs'> {
  const { volume, fadeIn, fadeOut } = getClipAudioSettings(clip, durationMs / 1000);

  return {
    volume: muted ? 0 : volume,
    ...(fadeIn > 0 ? { fadeInMs: toMs(fadeIn) } : {}),
    ...(fadeOut > 0 ? { fadeOutMs: toMs(fadeOut) } : {}),
  };
}

export function toCapcutTimeline(
  project: CapcutSourceProject,
  assets: ReadonlyMap<string, CapcutSourceAsset>,
): Timeline {
  const usedAssets = new Map<string, TimelineAsset>();
  const tracks: TimelineTrack[] = [];

  const useAsset = (assetId: string | undefined): TimelineAsset => {
    const source = assetId ? assets.get(assetId) : undefined;

    if (!source) {
      throw new CapcutExportError(
        'Dự án dùng tệp đã bị xóa khỏi thư viện. Gỡ clip đó rồi xuất lại.',
      );
    }

    const asset = usedAssets.get(source.id) ?? toTimelineAsset(source);
    usedAssets.set(source.id, asset);
    return asset;
  };

  // Mỗi track của dự án tách thành track media và track chữ vì CapCut không trộn hai loại.
  for (const [trackIndex, track] of project.timeline.tracks.entries()) {
    if (track.kind === 'audio') {
      const audioClips: MediaClip[] = [];
      let audioEndMs = 0;

      for (const clip of [...track.clips].sort((left, right) => left.start - right.start)) {
        const asset = useAsset(clip.assetId);
        const timing = toClipTiming(clip, audioEndMs, asset.durationMs ?? 0);

        if (timing) {
          audioClips.push({
            assetId: asset.id,
            startMs: timing.startMs,
            durationMs: timing.durationMs,
            sourceStartMs: timing.sourceStartMs,
            ...(timing.speed !== 1 ? { speed: timing.speed } : {}),
            ...toClipAudio(clip, timing.durationMs, track.muted),
          });
          audioEndMs = timing.startMs + timing.durationMs;
        }
      }

      if (audioClips.length > 0) {
        tracks.push({ kind: 'audio', clips: audioClips });
      }

      continue;
    }

    const mediaClips: MediaClip[] = [];
    const mediaSources: ProjectTimelineClip[] = [];
    const textClips: TextClip[] = [];
    let mediaEndMs = 0;
    let textEndMs = 0;

    for (const clip of [...track.clips].sort((left, right) => left.start - right.start)) {
      if (clip.kind === 'text') {
        const content = clip.text?.content ?? '';
        const timing = content.trim() ? toClipTiming(clip, textEndMs, null) : null;

        if (timing && clip.text) {
          textClips.push({
            ...toTextStyle(clip.text),
            startMs: timing.startMs,
            durationMs: timing.durationMs,
            layout: { x: clip.transform?.x ?? 0, y: clip.transform?.y ?? 0 },
          });
          textEndMs = timing.startMs + timing.durationMs;
        }

        continue;
      }

      const asset = useAsset(clip.assetId);
      const timing = toClipTiming(
        clip,
        mediaEndMs,
        asset.type === 'video' ? (asset.durationMs ?? 0) : null,
      );

      if (!timing) {
        continue;
      }

      mediaClips.push({
        assetId: asset.id,
        startMs: timing.startMs,
        durationMs: timing.durationMs,
        ...(asset.type === 'video'
          ? {
              sourceStartMs: timing.sourceStartMs,
              ...(timing.speed !== 1 ? { speed: timing.speed } : {}),
              ...toClipAudio(clip, timing.durationMs, track.muted),
            }
          : {}),
        layout: toClipLayout(clip.transform),
      });
      mediaSources.push(clip);
      mediaEndMs = timing.startMs + timing.durationMs;
    }

    if (trackIndex === 0) {
      attachTransitions(mediaClips, mediaSources);
    }

    if (mediaClips.length > 0) {
      tracks.push({ kind: 'media', clips: mediaClips });
    }

    if (textClips.length > 0) {
      tracks.push({ kind: 'text', clips: textClips });
    }
  }

  if (tracks.length === 0) {
    throw new CapcutExportError('Dự án chưa có clip nào để xuất.');
  }

  return {
    name: toExportProjectName(project.name, project.id),
    canvas: project.timeline.canvas ?? defaultCanvas,
    ...(project.timeline.background ? { background: project.timeline.background } : {}),
    fps: capcutFps,
    assets: [...usedAssets.values()],
    tracks,
  };
}
