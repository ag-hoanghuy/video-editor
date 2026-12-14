import { posix } from 'node:path';
import { NAME_PATTERN } from './config';
import { CapcutExportError, Timeline, TimelineAsset } from './types';

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;
const MIN_SPEED = 0.1;
const MAX_SPEED = 10;

function fail(message: string): never {
  throw new CapcutExportError(message);
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isPositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** Ném CapcutExportError với thông báo cụ thể nếu timeline không hợp lệ. */
export function validateTimeline(timeline: Timeline): void {
  if (typeof timeline !== 'object' || timeline === null) fail('Timeline phải là một object');
  if (typeof timeline.name !== 'string' || !NAME_PATTERN.test(timeline.name)) {
    fail('name chỉ gồm A-Z a-z 0-9 _ - và dài 1-64 ký tự');
  }
  if (
    !timeline.canvas ||
    !isPositiveInt(timeline.canvas.width) ||
    !isPositiveInt(timeline.canvas.height)
  ) {
    fail('canvas.width và canvas.height phải là số nguyên dương');
  }
  if (timeline.background !== undefined && !HEX_COLOR.test(timeline.background)) {
    fail('background phải có dạng #RRGGBB');
  }
  if (!isPositiveInt(timeline.fps)) fail('fps phải là số nguyên dương');
  if (!Array.isArray(timeline.assets)) fail('assets phải là mảng');
  if (!Array.isArray(timeline.tracks) || timeline.tracks.length === 0)
    fail('tracks phải là mảng không rỗng');

  const assets = new Map<string, TimelineAsset>();
  const basenames = new Set<string>();
  for (const asset of timeline.assets) {
    if (typeof asset.id !== 'string' || asset.id === '') fail('Mỗi asset cần id');
    if (assets.has(asset.id)) fail(`Trùng asset id "${asset.id}"`);
    if (asset.type !== 'video' && asset.type !== 'image' && asset.type !== 'audio')
      fail(`Asset "${asset.id}": type phải là video, image hoặc audio`);
    if (typeof asset.file !== 'string' || asset.file === '')
      fail(`Asset "${asset.id}": thiếu file`);
    if (
      asset.file.includes('\\') ||
      posix.isAbsolute(asset.file) ||
      /^[A-Za-z]:/.test(asset.file)
    ) {
      fail(`Asset "${asset.id}": file phải là đường dẫn tương đối dùng dấu "/"`);
    }
    if (posix.normalize(asset.file).split('/').includes('..')) {
      fail(`Asset "${asset.id}": file không được chứa ".."`);
    }
    const base = posix.basename(asset.file);
    if (!/^[A-Za-z0-9._-]+$/.test(base)) {
      fail(`Asset "${asset.id}": tên file chỉ gồm A-Z a-z 0-9 . _ -`);
    }
    if (basenames.has(base)) fail(`Trùng tên file media "${base}"`);
    basenames.add(base);
    if (asset.type !== 'audio' && (!isPositiveInt(asset.width) || !isPositiveInt(asset.height))) {
      fail(`Asset "${asset.id}": width và height phải là số nguyên dương`);
    }
    if (asset.type !== 'image' && !isPositive(asset.durationMs)) {
      fail(`Asset "${asset.id}": ${asset.type} cần durationMs > 0`);
    }
    assets.set(asset.id, asset);
  }

  timeline.tracks.forEach((track, index) => {
    const label = `Track ${index + 1}`;
    if (track.kind !== 'media' && track.kind !== 'text' && track.kind !== 'audio')
      fail(`${label}: kind phải là media, text hoặc audio`);
    if (!Array.isArray(track.clips)) fail(`${label}: clips phải là mảng`);
    const ranges: Array<[number, number]> = [];
    track.clips.forEach((clip, clipIndex) => {
      const clipLabel = `${label}, clip ${clipIndex + 1}`;
      if (!isNonNegative(clip.startMs)) fail(`${clipLabel}: startMs phải >= 0`);
      if (!isPositive(clip.durationMs)) fail(`${clipLabel}: durationMs phải > 0`);
      ranges.push([clip.startMs, clip.startMs + clip.durationMs]);
      if (track.kind === 'text') {
        const text = (clip as { text?: unknown }).text;
        if (typeof text !== 'string' || text === '') fail(`${clipLabel}: text không được rỗng`);
        const color = (clip as { color?: unknown }).color;
        if (color !== undefined && (typeof color !== 'string' || !HEX_COLOR.test(color))) {
          fail(`${clipLabel}: color phải dạng #RRGGBB`);
        }
        const textClip = clip as { stroke?: { color: string }; backgroundColor?: string };
        if (textClip.stroke && !HEX_COLOR.test(textClip.stroke.color)) {
          fail(`${clipLabel}: màu viền phải dạng #RRGGBB`);
        }
        if (textClip.backgroundColor !== undefined && !HEX_COLOR.test(textClip.backgroundColor)) {
          fail(`${clipLabel}: màu nền chữ phải dạng #RRGGBB`);
        }
        return;
      }
      const transition = (clip as { transition?: { durationMs?: unknown } }).transition;
      if (transition && (track.kind !== 'media' || !isPositive(transition.durationMs))) {
        fail(`${clipLabel}: chuyển cảnh chỉ có ở clip video/ảnh và cần durationMs > 0`);
      }
      const mediaClip = clip as {
        assetId?: string;
        sourceStartMs?: number;
        speed?: number;
        fadeInMs?: number;
        fadeOutMs?: number;
      };
      const asset = mediaClip.assetId === undefined ? undefined : assets.get(mediaClip.assetId);
      if (!asset) fail(`${clipLabel}: assetId "${mediaClip.assetId}" không có trong assets`);
      if ((asset.type === 'audio') !== (track.kind === 'audio')) {
        fail(`${clipLabel}: track audio chỉ chứa asset audio và ngược lại`);
      }
      const layout = (clip as { layout?: { alpha?: unknown } }).layout;
      if (layout?.alpha !== undefined && (!isNonNegative(layout.alpha) || layout.alpha > 1)) {
        fail(`${clipLabel}: alpha phải trong khoảng 0..1`);
      }
      if (asset.type === 'image' && mediaClip.sourceStartMs !== undefined) {
        fail(`${clipLabel}: ảnh không có sourceStartMs`);
      }
      const speed = mediaClip.speed ?? 1;
      if (!isPositive(speed) || speed < MIN_SPEED || speed > MAX_SPEED) {
        fail(`${clipLabel}: speed phải trong khoảng ${MIN_SPEED}..${MAX_SPEED}`);
      }
      if (asset.type === 'image' && speed !== 1) fail(`${clipLabel}: ảnh không đổi được tốc độ`);
      const fadeInMs = mediaClip.fadeInMs ?? 0;
      const fadeOutMs = mediaClip.fadeOutMs ?? 0;
      if (!isNonNegative(fadeInMs) || !isNonNegative(fadeOutMs)) {
        fail(`${clipLabel}: fade phải >= 0`);
      }
      if (fadeInMs + fadeOutMs > clip.durationMs) {
        fail(`${clipLabel}: tổng fade in và fade out dài hơn clip`);
      }
      if (asset.type !== 'image') {
        const sourceStart = mediaClip.sourceStartMs ?? 0;
        if (!isNonNegative(sourceStart)) fail(`${clipLabel}: sourceStartMs phải >= 0`);
        if (sourceStart + Math.round(clip.durationMs * speed) > (asset.durationMs as number)) {
          fail(`${clipLabel}: đoạn cắt vượt quá độ dài video "${asset.id}"`);
        }
      }
    });
    ranges.sort((a, b) => a[0] - b[0]);
    ranges.forEach(([start], i) => {
      const previous = ranges[i - 1];
      if (previous && start < previous[1])
        fail(`${label}: các clip chồng lên nhau, hãy đặt vào track khác`);
    });
  });
}
