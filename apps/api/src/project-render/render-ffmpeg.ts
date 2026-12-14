import type { ProjectTransitionType } from '@ag-go-video-editor/shared';
import {
  isDipTransition,
  type RenderAudioLayer,
  type RenderMediaLayer,
  type RenderPlan,
  type RenderTrack,
} from './render-plan';

export interface RenderInputFiles {
  // Đường dẫn tương đối với thư mục làm việc của ffmpeg.
  mediaFiles: ReadonlyMap<string, string>;
  // Asset video có track tiếng; video không tiếng thì không lấy [n:a] (ffmpeg sẽ báo lỗi).
  audioAssetIds: ReadonlySet<string>;
  // Tệp .ass của từng track có chữ, theo chỉ số track trong plan.
  subtitleFiles: ReadonlyMap<number, string>;
  // Thư mục font (tương đối) cho libass; thiếu thì chỉ dùng font hệ thống.
  fontsDirectory?: string;
  outputFile: string;
}

const audioSampleRate = 48000;

function formatNumber(value: number): string {
  return Number(value.toFixed(4)).toString();
}

// Độ dài đoạn nguồn cần đọc của một lớp (giây).
function sourceDuration(layer: RenderMediaLayer | RenderAudioLayer): string {
  return formatNumber(layer.duration * layer.speed);
}

/*
 * atempo đổi tốc độ mà giữ cao độ giọng. FFmpeg cũ chỉ nhận 0,5..2 cho mỗi atempo nên tách thành chuỗi
 * nhân lại đúng tốc độ (ví dụ 0,1 = 0,5 × 0,5 × 0,5 × 0,8).
 */
export function atempoFilters(speed: number): string[] {
  const filters: string[] = [];
  let remaining = speed;

  while (remaining < 0.5) {
    filters.push('atempo=0.5');
    remaining /= 0.5;
  }

  while (remaining > 2) {
    filters.push('atempo=2');
    remaining /= 2;
  }

  if (Math.abs(remaining - 1) > 0.0001) {
    filters.push(`atempo=${formatNumber(remaining)}`);
  }

  return filters;
}

/*
 * Tiếng của clip: đưa về 48 kHz stereo, đổi tốc độ, áp âm lượng và fade theo thời gian trong clip trên
 * timeline (input đã bắt đầu từ điểm cắt nên mốc 0 là đầu clip), rồi dời tới vị trí trên timeline.
 */
function audioFilter(
  input: number,
  layer: RenderMediaLayer | RenderAudioLayer,
  label: number,
): string {
  const { volume, fadeIn, fadeOut } = layer.audio;
  const extension = layer.type === 'media' ? layer.extension : undefined;
  // Input đọc thêm nguồn hai đầu cho chuyển cảnh: tiếng chỉ lấy đúng đoạn của clip.
  const trim = extension
    ? [
        `atrim=start=${formatNumber((extension.before - extension.padBefore) * layer.speed)}:duration=${sourceDuration(layer)}`,
        'asetpts=PTS-STARTPTS',
      ]
    : [];
  const chain = [
    ...trim,
    `aformat=sample_rates=${audioSampleRate}:channel_layouts=stereo`,
    ...atempoFilters(layer.speed),
  ];

  if (volume < 1) {
    chain.push(`volume=${formatNumber(volume)}`);
  }

  if (fadeIn > 0) {
    chain.push(`afade=t=in:st=0:d=${formatNumber(fadeIn)}`);
  }

  if (fadeOut > 0) {
    chain.push(
      `afade=t=out:st=${formatNumber(layer.duration - fadeOut)}:d=${formatNumber(fadeOut)}`,
    );
  }

  chain.push(`adelay=delays=${Math.round(layer.start * 1000)}:all=1`);
  return `[${input}:a]${chain.join(',')}[audio${label}]`;
}

/*
 * Lật, độ trong suốt rồi xoay quanh tâm (dương là chiều kim đồng hồ như web). Xoay cần kênh alpha để góc
 * trống trong suốt; khung sau xoay to ra (rotw/roth) nhưng overlay vẫn neo theo tâm nên vị trí không lệch.
 */
function appearanceFilters(layer: RenderMediaLayer): string[] {
  const { rotation = 0, flipX, flipY, opacity = 1 } = layer.transform;
  const filters = [...(flipX ? ['hflip'] : []), ...(flipY ? ['vflip'] : [])];

  if (opacity < 1 || rotation % 360 !== 0) {
    filters.push('format=rgba');
  }

  if (opacity < 1) {
    filters.push(`colorchannelmixer=aa=${formatNumber(Math.max(0, opacity))}`);
  }

  if (rotation % 360 !== 0) {
    const radians = formatNumber((rotation * Math.PI) / 180);
    filters.push(`rotate=${radians}:ow=rotw(${radians}):oh=roth(${radians}):c=none`);
  }

  return filters;
}

function mediaInput(layer: RenderMediaLayer, file: string, fps: number): string[] {
  /*
   * -ss trước -i: ffmpeg nhảy thẳng tới đoạn cần dùng; ảnh lặp thành video đủ dài clip.
   * Mỗi video giải mã 1 luồng vì nhiều lớp video giải mã cùng lúc.
   */
  return layer.kind === 'video'
    ? [
        '-threads',
        '1',
        '-ss',
        formatNumber(layer.sourceStart),
        '-t',
        sourceDuration(layer),
        '-i',
        file,
      ]
    : ['-loop', '1', '-framerate', String(fps), '-t', formatNumber(layer.duration), '-i', file];
}

// Dời khung hình tới vị trí trên timeline; clip đổi tốc độ thì giãn/nén mốc thời gian theo tốc độ.
function timingFilter(layer: RenderMediaLayer, start: string): string {
  return layer.speed === 1
    ? `setpts=PTS-STARTPTS+${start}/TB`
    : `setpts=(PTS-STARTPTS)/${formatNumber(layer.speed)}+${start}/TB`;
}

// Thu về khung vừa khít (scale 1 như object-fit: contain) nhân scale, rồi lật/mờ/xoay.
function layerShapeFilters(layer: RenderMediaLayer, width: number, height: number): string[] {
  const boxWidth = Math.max(2, Math.round(width * layer.transform.scale));
  const boxHeight = Math.max(2, Math.round(height * layer.transform.scale));

  return [
    `scale=w=${boxWidth}:h=${boxHeight}:force_original_aspect_ratio=decrease`,
    'setsar=1',
    ...appearanceFilters(layer),
  ];
}

// Tâm lớp trên khung theo x, y (y dương là lên trên) để overlay neo theo tâm.
function layerPosition(layer: RenderMediaLayer, width: number, height: number): string {
  const centerX = formatNumber(width / 2 + (layer.transform.x * width) / 2);
  const centerY = formatNumber(height / 2 - (layer.transform.y * height) / 2);
  return `x=${centerX}-w/2:y=${centerY}-h/2`;
}

// Hiệu ứng xfade của chuyển cảnh chồng hình (xem trước trên web bắt chước đúng các kiểu này).
const xfadeTransitions: Partial<Record<ProjectTransitionType, string>> = {
  dissolve: 'fade',
  slide: 'slideleft',
  wipe: 'wiperight',
  zoom: 'zoomin',
};

// Các lớp media liền nhau trên track nối với nhau bằng chuyển cảnh, dựng chung thành một luồng.
function getTransitionGroups(track: RenderTrack): RenderMediaLayer[][] {
  const groups: RenderMediaLayer[][] = [];
  let current: RenderMediaLayer[] = [];

  for (const layer of track.layers) {
    if (layer.type !== 'media') {
      continue;
    }

    if (current.length > 0 || layer.transitionOut) {
      current.push(layer);
    }

    if (current.length > 0 && !layer.transitionOut) {
      groups.push(current);
      current = [];
    }
  }

  return groups;
}

interface RenderGraph {
  inputs: string[];
  filters: string[];
  audioLabels: string[];
  nextInput: () => number;
  nextLabel: () => number;
}

/*
 * Nhóm chuyển cảnh: mỗi clip dựng trên một khung đặc màu nền (dài thêm phần chạy chuyển cảnh, thiếu
 * nguồn thì tpad đứng khung), rồi nối bằng xfade (chồng hình) hoặc concat kèm fade màu (mờ qua đen/
 * trắng: nửa trước clip trước tối dần, nửa sau clip sau sáng dần). Cả nhóm phủ lên khung ở đúng vị trí.
 */
function addTransitionGroup(
  group: readonly RenderMediaLayer[],
  graph: RenderGraph,
  plan: RenderPlan,
  files: RenderInputFiles,
  muted: boolean,
  video: string,
): string {
  const { width, height } = plan.canvas;
  let stream = '';
  let streamLength = 0;

  group.forEach((layer, index) => {
    const file = files.mediaFiles.get(layer.assetId);

    if (!file) {
      throw new Error(`Thiếu tệp nguồn của asset ${layer.assetId}.`);
    }

    const extension = layer.extension ?? { before: 0, after: 0, padBefore: 0, padAfter: 0 };
    const length = layer.duration + extension.before + extension.after;
    const previous = group[index - 1]?.transitionOut;
    const next = layer.transitionOut;
    const input = graph.nextInput();
    const label = graph.nextLabel();

    if (layer.kind === 'video') {
      const readBefore = extension.before - extension.padBefore;
      const readAfter = extension.after - extension.padAfter;
      graph.inputs.push(
        '-threads',
        '1',
        '-ss',
        formatNumber(layer.sourceStart - readBefore * layer.speed),
        '-t',
        formatNumber((layer.duration + readBefore + readAfter) * layer.speed),
        '-i',
        file,
      );
    } else {
      graph.inputs.push(
        '-loop',
        '1',
        '-framerate',
        String(plan.fps),
        '-t',
        formatNumber(length),
        '-i',
        file,
      );
    }

    const pads =
      extension.padBefore > 0 || extension.padAfter > 0
        ? [
            `tpad=start_duration=${formatNumber(extension.padBefore)}:start_mode=clone:stop_duration=${formatNumber(extension.padAfter)}:stop_mode=clone`,
          ]
        : [];
    const fades = [
      ...(previous && isDipTransition(previous)
        ? [
            `fade=t=in:st=0:d=${formatNumber(previous.duration / 2)}:color=${previous.type === 'fade-black' ? 'black' : 'white'}`,
          ]
        : []),
      ...(next && isDipTransition(next)
        ? [
            `fade=t=out:st=${formatNumber(length - next.duration / 2)}:d=${formatNumber(next.duration / 2)}:color=${next.type === 'fade-black' ? 'black' : 'white'}`,
          ]
        : []),
    ];

    graph.filters.push(
      `[${input}:v]${[...layerShapeFilters(layer, width, height), timingFilter(layer, '0'), ...pads].join(',')}[glayer${label}]`,
      `color=c=0x${plan.background.slice(1)}:s=${width}x${height}:r=${plan.fps}:d=${formatNumber(length)}[gbase${label}]`,
      `[gbase${label}][glayer${label}]overlay=${layerPosition(layer, width, height)}:eof_action=repeat,${['format=yuv420p', 'setpts=PTS-STARTPTS', ...fades].join(',')}[gclip${label}]`,
    );

    if (!muted && layer.kind === 'video' && files.audioAssetIds.has(layer.assetId)) {
      graph.filters.push(audioFilter(input, layer, label));
      graph.audioLabels.push(`[audio${label}]`);
    }

    if (index === 0 || !previous) {
      stream = `[gclip${label}]`;
      streamLength = length;
      return;
    }

    const joined = `[gjoin${label}]`;

    if (isDipTransition(previous)) {
      // concat đổi timebase sang micro-giây; xfade phía sau cần cùng timebase với từng cảnh.
      graph.filters.push(`${stream}[gclip${label}]concat=n=2:v=1:a=0,settb=1/${plan.fps}${joined}`);
      streamLength += length;
    } else {
      graph.filters.push(
        `${stream}[gclip${label}]xfade=transition=${xfadeTransitions[previous.type] ?? 'fade'}:duration=${formatNumber(previous.duration)}:offset=${formatNumber(streamLength - previous.duration)}${joined}`,
      );
      streamLength += length - previous.duration;
    }

    stream = joined;
  });

  const first = group[0];
  const last = group[group.length - 1];

  if (!first || !last) {
    return video;
  }

  const label = graph.nextLabel();
  const start = formatNumber(first.start);
  const end = formatNumber(last.start + last.duration);
  graph.filters.push(
    `${stream}setpts=PTS-STARTPTS+${start}/TB[group${label}]`,
    `${video}[group${label}]overlay=x=0:y=0:eof_action=pass:enable='gte(t,${start})*lt(t,${end})'[video${label}]`,
  );

  return `[video${label}]`;
}

/*
 * Lớp chỉ hiện trong [start, end) như phần xem trước.
 * Mỗi clip media là một input riêng, thu về khung vừa khít (scale 1 như object-fit: contain) nhân scale,
 * dời PTS tới thời điểm trên timeline rồi phủ lên lớp dưới quanh tâm theo x, y (y dương là lên trên).
 * Chữ của mỗi track vẽ ngay sau media cùng track để giữ đúng thứ tự lớp.
 */
// threads giới hạn số luồng filter và mã hóa để không chiếm hết CPU của máy chủ dùng chung.
export function buildRenderArguments(
  plan: RenderPlan,
  files: RenderInputFiles,
  threads: number,
): string[] {
  const { width, height } = plan.canvas;
  const threadCount = String(threads);
  const total = formatNumber(plan.durationSeconds);
  const inputs: string[] = [];
  const filters = [
    `color=c=0x${plan.background.slice(1)}:s=${width}x${height}:r=${plan.fps}:d=${total}[base]`,
    `anullsrc=r=${audioSampleRate}:cl=stereo,atrim=duration=${total}[silence]`,
  ];
  const audioLabels = ['[silence]'];
  let video = '[base]';
  let inputIndex = 0;
  let layerIndex = 0;
  const graph: RenderGraph = {
    inputs,
    filters,
    audioLabels,
    nextInput: () => inputIndex++,
    nextLabel: () => layerIndex++,
  };

  plan.tracks.forEach((track, trackIndex) => {
    const groups = getTransitionGroups(track);
    const groupedLayers = new Set(groups.flat());

    for (const layer of track.layers) {
      if (layer.type === 'media' && groupedLayers.has(layer)) {
        const group = groups.find((item) => item[0] === layer);

        if (group) {
          video = addTransitionGroup(group, graph, plan, files, track.muted, video);
        }

        continue;
      }

      if (layer.type === 'text' || (layer.type === 'audio' && track.muted)) {
        continue;
      }

      const file = files.mediaFiles.get(layer.assetId);

      if (!file) {
        throw new Error(`Thiếu tệp nguồn của asset ${layer.assetId}.`);
      }

      if (layer.type === 'audio') {
        const input = inputIndex++;
        const label = layerIndex++;
        inputs.push(
          '-ss',
          formatNumber(layer.sourceStart),
          '-t',
          sourceDuration(layer),
          '-i',
          file,
        );
        filters.push(audioFilter(input, layer, label));
        audioLabels.push(`[audio${label}]`);
        continue;
      }

      const input = inputIndex++;
      const label = layerIndex++;
      const start = formatNumber(layer.start);
      const end = formatNumber(layer.start + layer.duration);
      const layerFilters = [...layerShapeFilters(layer, width, height), timingFilter(layer, start)];

      inputs.push(...mediaInput(layer, file, plan.fps));
      filters.push(
        `[${input}:v]${layerFilters.join(',')}[layer${label}]`,
        `${video}[layer${label}]overlay=${layerPosition(layer, width, height)}:eof_action=pass:enable='gte(t,${start})*lt(t,${end})'[video${label}]`,
      );
      video = `[video${label}]`;

      if (!track.muted && layer.kind === 'video' && files.audioAssetIds.has(layer.assetId)) {
        filters.push(audioFilter(input, layer, label));
        audioLabels.push(`[audio${label}]`);
      }
    }

    const subtitleFile = files.subtitleFiles.get(trackIndex);

    if (subtitleFile) {
      const fontsOption = files.fontsDirectory ? `:fontsdir=${files.fontsDirectory}` : '';
      filters.push(`${video}ass=filename=${subtitleFile}${fontsOption}[text${trackIndex}]`);
      video = `[text${trackIndex}]`;
    }
  });

  filters.push(`${video}format=yuv420p[videoOut]`);
  // normalize=0: mỗi clip giữ nguyên âm lượng như khi xem trước, không bị chia nhỏ theo số track.
  filters.push(
    `${audioLabels.join('')}amix=inputs=${audioLabels.length}:duration=first:normalize=0[audioOut]`,
  );

  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    ...inputs,
    '-filter_complex_threads',
    threadCount,
    '-filter_complex',
    filters.join(';'),
    '-map',
    '[videoOut]',
    '-map',
    '[audioOut]',
    '-t',
    total,
    '-r',
    String(plan.fps),
    '-threads',
    threadCount,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '21',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-movflags',
    '+faststart',
    files.outputFile,
  ];
}
