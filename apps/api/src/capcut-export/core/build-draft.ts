import { posix } from 'node:path';
import {
  COVER_FILE,
  DRAFT_NEW_VERSION,
  DRAFT_PATH_TOKEN,
  DRAFT_VERSION,
  FLOAT_KEYS,
  MEDIA_DIR,
  PHOTO_DURATION_US,
  PLATFORM,
  TEXT_DEFAULTS,
  TEXT_RENDER_INDEX_BASE,
} from './config';
import { stringifyDraft } from './json';
import { ClipLayout, ClipTransition, TextClip, Timeline, TimelineAsset } from './types';

export interface BuildContext {
  draftId: string;
  nowUs: number;
  newId: () => string;
  /** Tổng dung lượng media (byte), dùng cho draft_timeline_materials_size_. */
  mediaBytes: number;
}

const msToUs = (ms: number): number => Math.round(ms * 1000);

function mediaFileName(asset: TimelineAsset): string {
  return posix.basename(asset.file);
}

function timelineDurationUs(timeline: Timeline): number {
  let end = 0;
  for (const track of timeline.tracks) {
    for (const clip of track.clips) end = Math.max(end, msToUs(clip.startMs + clip.durationMs));
  }
  return end;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => c / 255) as [number, number, number];
}

function emptyMaterials(): Record<string, unknown[]> {
  const keys = [
    'ai_translates',
    'audio_balances',
    'audio_effects',
    'audio_fades',
    'audio_track_indexes',
    'audios',
    'beats',
    'canvases',
    'chromas',
    'color_curves',
    'common_mask',
    'digital_human_model_dressing',
    'digital_humans',
    'drafts',
    'effects',
    'flowers',
    'green_screens',
    'handwrites',
    'hsl',
    'images',
    'log_color_wheels',
    'loudnesses',
    'manual_beautys',
    'manual_deformations',
    'material_animations',
    'material_colors',
    'multi_language_refs',
    'placeholder_infos',
    'placeholders',
    'plugin_effects',
    'primary_color_wheels',
    'realtime_denoises',
    'shapes',
    'smart_crops',
    'smart_relights',
    'sound_channel_mappings',
    'speeds',
    'stickers',
    'tail_leaders',
    'text_templates',
    'texts',
    'time_marks',
    'transitions',
    'video_effects',
    'video_trackings',
    'videos',
    'vocal_beautifys',
    'vocal_separations',
  ];
  return Object.fromEntries(keys.map((key) => [key, []]));
}

function speedMaterial(id: string, speed: number) {
  return { id, type: 'speed', speed, mode: 0, curve_speed: null };
}

// Cấu trúc theo dự án CapCut 9.9.0.4252 tự lưu khi chọn Canvas > Color; màu ghi dạng #rrggbbaa.
function canvasColorMaterial(id: string, background: string) {
  return {
    id,
    type: 'canvas_color',
    color: `${background.toLowerCase()}ff`,
    blur: 0,
    image: '',
    album_image: '',
    image_id: '',
    image_name: '',
    source_platform: 0,
    team_id: '',
  };
}

// Cấu trúc theo dự án CapCut 9.9.0.4252 tự lưu khi chỉnh fade (đơn vị micro-giây).
function audioFadeMaterial(id: string, fadeInMs: number, fadeOutMs: number) {
  return {
    id,
    type: 'audio_fade',
    fade_type: 0,
    fade_in_duration: msToUs(fadeInMs),
    fade_out_duration: msToUs(fadeOutMs),
  };
}

/** Nhạc nhập từ máy: CapCut 9.9.0.4252 ghi type 'extract_music', category 'local'. */
function audioMaterial(asset: TimelineAsset, id: string, musicId: string) {
  return {
    id,
    local_material_id: id,
    music_id: musicId,
    name: mediaFileName(asset),
    path: `${DRAFT_PATH_TOKEN}/${MEDIA_DIR}/${mediaFileName(asset)}`,
    type: 'extract_music',
    duration: msToUs(asset.durationMs as number),
    category_id: '',
    category_name: 'local',
    check_flag: 1,
    wave_points: [],
    app_id: 0,
    source_platform: 0,
    copyright_limit_type: 'none',
    effect_id: '',
    formula_id: '',
    intensifies_path: '',
    query: '',
    request_id: '',
    resource_id: '',
    search_id: '',
    team_id: '',
    text_id: '',
    tone_category_id: '',
    tone_category_name: '',
    tone_effect_id: '',
    tone_effect_name: '',
    tone_speaker: '',
    tone_type: '',
    video_id: '',
  };
}

function mediaDurationUs(asset: TimelineAsset): number {
  return asset.type === 'image' ? PHOTO_DURATION_US : msToUs(asset.durationMs as number);
}

function videoMaterial(asset: TimelineAsset, id: string) {
  return {
    id,
    local_material_id: '',
    material_id: id,
    material_name: mediaFileName(asset),
    path: `${DRAFT_PATH_TOKEN}/${MEDIA_DIR}/${mediaFileName(asset)}`,
    media_path: '',
    type: asset.type === 'video' ? 'video' : 'photo',
    width: asset.width,
    height: asset.height,
    duration: asset.type === 'video' ? msToUs(asset.durationMs as number) : PHOTO_DURATION_US,
    audio_fade: null,
    category_id: '',
    category_name: 'local',
    check_flag: 63487,
    crop: {
      upper_left_x: 0,
      upper_left_y: 0,
      upper_right_x: 1,
      upper_right_y: 0,
      lower_left_x: 0,
      lower_left_y: 1,
      lower_right_x: 1,
      lower_right_y: 1,
    },
    crop_ratio: 'free',
    crop_scale: 1,
  };
}

// Cấu trúc theo dự án CapCut 9.9.0.4252 tự lưu khi thêm chuyển cảnh (đơn vị micro-giây).
function transitionMaterial(id: string, transition: ClipTransition) {
  return {
    id,
    type: 'transition',
    name: transition.name,
    effect_id: transition.effectId,
    resource_id: transition.effectId,
    third_resource_id: transition.effectId,
    source_platform: 1,
    sub_type: 0,
    adjust_params: [],
    // Đường dẫn bộ nhớ đệm khác nhau theo máy; để trống thì CapCut tải hiệu ứng theo effect_id.
    path: '',
    duration: msToUs(transition.durationMs),
    is_overlap: transition.isOverlap,
    platform: 'all',
    category_id: transition.categoryId,
    category_name: transition.categoryName,
    request_id: '',
    is_ai_transition: false,
    video_path: '',
    task_id: '',
  };
}

const solidColor = (hex: string) => ({
  render_type: 'solid',
  solid: { alpha: 1, color: hexToRgb(hex) },
});

const textAlignments = { left: 0, center: 1, right: 2 } as const;

/*
 * Kiểu chữ theo các mẫu CapCut 9.9.0.4252 tự lưu: viền và bóng nằm trong styles của content, hộp nền
 * nằm ở cấp material; check_flag bật thêm 8 (viền), 16 (nền), 32 (bóng) như CapCut ghi.
 */
function textMaterial(clip: TextClip, id: string, newId: () => string) {
  const text = clip.text.normalize('NFC');
  const font = clip.font;
  const style = {
    range: [0, [...text].length],
    size: clip.size ?? TEXT_DEFAULTS.size,
    bold: clip.bold ?? TEXT_DEFAULTS.bold,
    italic: clip.italic ?? false,
    underline: clip.underline ?? false,
    strokes: clip.stroke
      ? [{ alpha: 1, content: solidColor(clip.stroke.color), width: clip.stroke.width }]
      : [],
    ...(clip.shadow
      ? {
          shadows: [
            {
              alpha: 0.65,
              angle: -45,
              content: solidColor('#000000'),
              diffuse: 0,
              distance: 8,
              feather: 0.15,
            },
          ],
        }
      : {}),
    ...(font ? { font: { path: '', id: font.resourceId } } : {}),
    useLetterColor: true,
    fill: { alpha: 1, content: solidColor(clip.color ?? TEXT_DEFAULTS.color) },
  };
  const checkFlag =
    7 | (clip.stroke ? 8 : 0) | (clip.backgroundColor ? 16 : 0) | (clip.shadow ? 32 : 0);
  return {
    id,
    type: 'text',
    alignment: textAlignments[clip.align ?? 'center'],
    typesetting: 0,
    letter_spacing: 0,
    line_spacing: clip.lineSpacing ?? 0.02,
    line_feed: 1,
    line_max_width: 0.9,
    force_apply_line_max_width: false,
    check_flag: checkFlag,
    global_alpha: 1,
    underline: clip.underline ?? false,
    ...(clip.stroke
      ? { border_color: clip.stroke.color.toLowerCase(), border_width: clip.stroke.width }
      : {}),
    ...(clip.backgroundColor
      ? {
          background_style: 1,
          background_color: clip.backgroundColor.toLowerCase(),
          background_alpha: 1,
          background_round_radius: 0.4,
          background_width: 0.28,
          background_height: 0.28,
        }
      : {}),
    ...(font
      ? {
          font_resource_id: font.resourceId,
          font_path: '',
          fonts: [
            {
              id: newId(),
              resource_id: font.resourceId,
              third_resource_id: '',
              category_id: 'preset',
              category_name: 'Presets',
              source_platform: 1,
              path: '',
              effect_id: font.resourceId,
              title: font.title,
              team_id: '',
              file_uri: '',
              request_id: '',
            },
          ],
        }
      : {}),
    content: stringifyDraft({ text, styles: [style] }, { floatKeys: FLOAT_KEYS, spaced: true }),
  };
}

function segmentCommon(
  id: string,
  materialId: string,
  startUs: number,
  durationUs: number,
  source: { start: number; duration: number } | null,
  volume: number,
  speed: { id: string; speed: number },
  layout: ClipLayout,
  renderIndex: number,
) {
  const scale = layout.scale ?? 1;
  return {
    id,
    material_id: materialId,
    target_timerange: { start: startUs, duration: durationUs },
    source_timerange: source,
    speed: speed.speed,
    volume,
    extra_material_refs: [speed.id],
    common_keyframes: [],
    keyframe_refs: [],
    clip: {
      alpha: layout.alpha ?? 1,
      flip: { horizontal: layout.flipHorizontal ?? false, vertical: layout.flipVertical ?? false },
      rotation: layout.rotation ?? 0,
      scale: { x: scale, y: scale },
      transform: { x: layout.x ?? 0, y: layout.y ?? 0 },
    },
    uniform_scale: { on: true, value: 1 },
    render_index: renderIndex,
    track_render_index: 0,
    track_attribute: 0,
    visible: true,
    reverse: false,
    enable_adjust: true,
    enable_color_correct_adjust: false,
    enable_color_curves: true,
    enable_color_match_adjust: false,
    enable_color_wheels: true,
    enable_lut: true,
    enable_smart_color_adjust: false,
    last_nonzero_volume: 1,
  };
}

/** Mỗi asset có một material id, dùng chung cho draft_content.json và draft_meta_info.json. */
export function assignMaterialIds(timeline: Timeline, newId: () => string): Map<string, string> {
  return new Map(timeline.assets.map((asset) => [asset.id, newId()]));
}

/** Dựng nội dung draft_content.json. Timeline đã được validateTimeline. */
export function buildDraftContent(
  timeline: Timeline,
  ctx: BuildContext,
  materialIdByAsset: Map<string, string>,
): string {
  // Gán lại các mảng sẽ ghi để có kiểu chắc chắn; khóa đã có nên thứ tự trong JSON không đổi.
  const videos: unknown[] = [];
  const audios: unknown[] = [];
  const audioFades: unknown[] = [];
  const speeds: unknown[] = [];
  const texts: unknown[] = [];
  const canvases: unknown[] = [];
  const transitions: unknown[] = [];
  const materials = {
    ...emptyMaterials(),
    audio_fades: audioFades,
    audios,
    canvases,
    videos,
    speeds,
    texts,
    transitions,
  };
  for (const asset of timeline.assets) {
    const materialId = materialIdByAsset.get(asset.id) as string;
    if (asset.type === 'audio') {
      materials.audios.push(audioMaterial(asset, materialId, ctx.newId()));
    } else {
      materials.videos.push(videoMaterial(asset, materialId));
    }
  }
  const assetById = new Map(timeline.assets.map((asset) => [asset.id, asset]));

  let mediaTrackIndex = 0;
  let textTrackIndex = 0;
  const tracks = timeline.tracks.map((track, index) => {
    const name = track.name ?? `Track ${String(index + 1).padStart(2, '0')}`;
    const segments: unknown[] = [];
    if (track.kind === 'media' || track.kind === 'audio') {
      const renderIndex = track.kind === 'media' ? mediaTrackIndex++ : 0;
      for (const clip of track.clips) {
        const asset = assetById.get(clip.assetId) as TimelineAsset;
        const speed = speedMaterial(ctx.newId(), clip.speed ?? 1);
        materials.speeds.push(speed);
        const durationUs = msToUs(clip.durationMs);
        const sourceStart = asset.type === 'image' ? 0 : msToUs(clip.sourceStartMs ?? 0);
        // CapCut lưu đoạn nguồn = độ dài trên timeline × tốc độ (2× dài 20 s đọc 40 s nguồn).
        const segment = segmentCommon(
          ctx.newId(),
          materialIdByAsset.get(asset.id) as string,
          msToUs(clip.startMs),
          durationUs,
          { start: sourceStart, duration: msToUs(clip.durationMs * speed.speed) },
          clip.volume ?? 0,
          speed,
          clip.layout ?? {},
          renderIndex,
        );
        /*
         * CapCut chỉ vẽ nền canvas sau clip của track chính (track video đầu tiên), mỗi clip giữ một
         * material nền riêng như khi bấm "Apply to all".
         */
        if (timeline.background && track.kind === 'media' && renderIndex === 0) {
          const canvas = canvasColorMaterial(ctx.newId(), timeline.background);
          materials.canvases.push(canvas);
          segment.extra_material_refs.push(canvas.id);
        }
        // CapCut lưu chuyển cảnh ở clip bên trái của điểm nối.
        if (clip.transition) {
          const transition = transitionMaterial(ctx.newId(), clip.transition);
          materials.transitions.push(transition);
          segment.extra_material_refs.push(transition.id);
        }
        const fadeInMs = clip.fadeInMs ?? 0;
        const fadeOutMs = clip.fadeOutMs ?? 0;
        if (fadeInMs > 0 || fadeOutMs > 0) {
          const fade = audioFadeMaterial(ctx.newId(), fadeInMs, fadeOutMs);
          materials.audio_fades.push(fade);
          segment.extra_material_refs.push(fade.id);
          /*
           * Với clip video, CapCut 9.9.0.4252 còn chép fade vào material của chính clip đó và bỏ fade
           * nếu thiếu (đã kiểm khi CapCut lưu lại). Material đang dùng chung theo tệp nên tách bản riêng.
           */
          if (asset.type === 'video') {
            const materialId = ctx.newId();
            materials.videos.push({ ...videoMaterial(asset, materialId), audio_fade: fade });
            segment.material_id = materialId;
          }
        }
        // Clip nhạc không có khung hình: CapCut tự lưu clip, uniform_scale, hdr_settings là null.
        segments.push(
          track.kind === 'audio'
            ? {
                ...segment,
                clip: null,
                uniform_scale: null,
                is_tone_modify: false,
                hdr_settings: null,
              }
            : {
                ...segment,
                is_tone_modify: false,
                hdr_settings: { intensity: 1, mode: 1, nits: 1000 },
              },
        );
      }
    } else {
      const renderIndex = TEXT_RENDER_INDEX_BASE + textTrackIndex++;
      for (const clip of track.clips as TextClip[]) {
        const speed = speedMaterial(ctx.newId(), 1);
        materials.speeds.push(speed);
        const textId = ctx.newId();
        materials.texts.push(textMaterial(clip, textId, ctx.newId));
        segments.push(
          segmentCommon(
            ctx.newId(),
            textId,
            msToUs(clip.startMs),
            msToUs(clip.durationMs),
            null,
            1,
            speed,
            clip.layout ?? {},
            renderIndex,
          ),
        );
      }
    }
    return {
      id: ctx.newId(),
      type: track.kind === 'media' ? 'video' : track.kind,
      name,
      attribute: 0,
      flag: 0,
      is_default_name: false,
      segments,
    };
  });

  const draft = {
    canvas_config: {
      width: timeline.canvas.width,
      height: timeline.canvas.height,
      ratio: 'original',
      background: null,
    },
    color_space: 0,
    config: {
      adjust_max_index: 1,
      attachment_info: [],
      combination_max_index: 1,
      export_range: null,
      extract_audio_last_index: 1,
      lyrics_recognition_id: '',
      lyrics_sync: true,
      lyrics_taskinfo: [],
      maintrack_adsorb: true,
      material_save_mode: 0,
      multi_language_current: 'none',
      multi_language_list: [],
      multi_language_main: 'none',
      multi_language_mode: 'none',
      original_sound_last_index: 1,
      record_audio_last_index: 1,
      sticker_max_index: 1,
      subtitle_keywords_config: null,
      subtitle_recognition_id: '',
      subtitle_sync: true,
      subtitle_taskinfo: [],
      system_font_list: [],
      use_float_render: false,
      video_mute: false,
      zoom_info_params: null,
    },
    cover: COVER_FILE,
    create_time: ctx.nowUs,
    duration: timelineDurationUs(timeline),
    extra_info: null,
    fps: timeline.fps,
    free_render_index_mode_on: false,
    group_container: null,
    id: ctx.draftId,
    is_drop_frame_timecode: false,
    keyframe_graph_list: [],
    keyframes: {
      adjusts: [],
      audios: [],
      effects: [],
      filters: [],
      handwrites: [],
      stickers: [],
      texts: [],
      videos: [],
    },
    last_modified_platform: { ...PLATFORM },
    lyrics_effects: [],
    materials,
    mutable_config: null,
    name: timeline.name,
    new_version: DRAFT_NEW_VERSION,
    path: '',
    platform: { ...PLATFORM },
    relationships: [],
    render_index_track_mode_on: false,
    retouch_cover: null,
    source: 'default',
    static_cover_image_path: '',
    time_marks: null,
    tracks,
    update_time: ctx.nowUs,
    version: DRAFT_VERSION,
  };
  return stringifyDraft(draft, { floatKeys: FLOAT_KEYS });
}

/** Dựng nội dung draft_meta_info.json (media bin dùng './media/<file>'). */
export function buildDraftMeta(
  timeline: Timeline,
  ctx: BuildContext,
  materialIdByAsset: Map<string, string>,
): string {
  const metetypes = { video: 'video', image: 'photo', audio: 'music' } as const;
  const files = timeline.assets.map((asset) => ({
    id: materialIdByAsset.get(asset.id) as string,
    metetype: metetypes[asset.type],
    file_Path: `./${MEDIA_DIR}/${mediaFileName(asset)}`,
    extra_info: mediaFileName(asset),
    duration: mediaDurationUs(asset),
    width: asset.width ?? 0,
    height: asset.height ?? 0,
    create_time: ctx.nowUs,
    import_time: ctx.nowUs,
    roughcut_time_range: {
      start: 0,
      duration: mediaDurationUs(asset),
    },
    sub_time_range: { start: 0, duration: -1 },
    type: 0,
  }));
  const meta = {
    cloud_draft_cover: false,
    cloud_draft_sync: false,
    cloud_package_completed_time: '',
    draft_cloud_capcut_purchase_info: '',
    draft_cloud_last_action_download: false,
    draft_cloud_package_type: '',
    draft_cloud_purchase_info: '',
    draft_cloud_template_id: '',
    draft_cloud_tutorial_info: '',
    draft_cloud_videocut_purchase_info: '',
    draft_cover: COVER_FILE,
    draft_deeplink_url: '',
    draft_enterprise_info: {
      draft_enterprise_extra: '',
      draft_enterprise_id: '',
      draft_enterprise_name: '',
      enterprise_material: [],
    },
    draft_fold_path: '',
    draft_id: ctx.draftId,
    draft_is_ae_produce: false,
    draft_is_ai_packaging_used: false,
    draft_is_ai_shorts: false,
    draft_is_ai_translate: false,
    draft_is_article_video_draft: false,
    draft_is_cloud_temp_draft: false,
    draft_is_from_deeplink: 'false',
    draft_is_invisible: false,
    draft_materials: [
      { type: 0, value: files },
      { type: 1, value: [] },
      { type: 2, value: [] },
      { type: 3, value: [] },
      { type: 6, value: [] },
      { type: 7, value: [] },
      { type: 8, value: [] },
    ],
    draft_materials_copied_info: [],
    draft_name: timeline.name,
    draft_new_version: '',
    draft_removable_storage_device: '',
    draft_root_path: '',
    draft_segment_extra_info: [],
    draft_timeline_materials_size_: ctx.mediaBytes,
    draft_type: '',
    tm_draft_cloud_completed: '',
    tm_draft_cloud_entry_id: 0,
    tm_draft_cloud_modified: 0,
    tm_draft_removed: 0,
    tm_duration: timelineDurationUs(timeline),
    tm_draft_create: ctx.nowUs,
    tm_draft_modified: ctx.nowUs,
  };
  return stringifyDraft(meta);
}
