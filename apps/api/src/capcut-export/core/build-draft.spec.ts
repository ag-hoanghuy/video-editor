import { describe, expect, it } from 'vitest';
import { assignMaterialIds, buildDraftContent, buildDraftMeta } from './build-draft';
import { DRAFT_PATH_TOKEN } from './config';
import type { TextClip, Timeline } from './types';

const timeline: Timeline = {
  name: 'Thu_nhac',
  canvas: { width: 1920, height: 1080 },
  fps: 30,
  assets: [
    { id: 'v', type: 'video', file: 'clip.mp4', width: 1920, height: 1080, durationMs: 10000 },
    { id: 'm', type: 'audio', file: 'nhac.mp3', durationMs: 32000 },
  ],
  tracks: [
    {
      kind: 'media',
      clips: [{ assetId: 'v', startMs: 0, durationMs: 6000, volume: 0.3, fadeInMs: 1000 }],
    },
    {
      kind: 'audio',
      clips: [
        {
          assetId: 'm',
          startMs: 1000,
          durationMs: 20000,
          sourceStartMs: 4000,
          volume: 0.5,
          fadeInMs: 2000,
          fadeOutMs: 3000,
        },
      ],
    },
  ],
};

function build(source: Timeline = timeline) {
  let counter = 0;
  const newId = () => `id-${++counter}`;
  const materialIds = assignMaterialIds(source, newId);
  const ctx = { draftId: 'draft', nowUs: 1, newId, mediaBytes: 100 };

  return {
    content: JSON.parse(buildDraftContent(source, ctx, materialIds)),
    meta: JSON.parse(buildDraftMeta(source, ctx, materialIds)),
    materialIds,
  };
}

describe('buildDraftContent với xoay, lật, độ trong suốt và màu nền', () => {
  const styledClip = {
    assetId: 'v',
    startMs: 0,
    durationMs: 2000,
    layout: { scale: 0.5, rotation: 30, alpha: 0.4, flipHorizontal: true },
  };
  const { content } = build({
    ...timeline,
    background: '#FF8000',
    tracks: [
      { kind: 'media', clips: [styledClip, { assetId: 'v', startMs: 2000, durationMs: 1000 }] },
      { kind: 'media', clips: [{ assetId: 'v', startMs: 0, durationMs: 1000 }] },
    ],
  });
  const [mainTrack, overlayTrack] = content.tracks;
  const canvasIds = new Set(content.materials.canvases.map((canvas: { id: string }) => canvas.id));

  it('ghi xoay, lật, độ trong suốt vào clip như CapCut tự lưu', () => {
    expect(mainTrack.segments[0].clip).toEqual({
      alpha: 0.4,
      flip: { horizontal: true, vertical: false },
      rotation: 30,
      scale: { x: 0.5, y: 0.5 },
      transform: { x: 0, y: 0 },
    });
    expect(mainTrack.segments[1].clip).toMatchObject({
      alpha: 1,
      flip: { horizontal: false, vertical: false },
      rotation: 0,
    });
  });

  it('mỗi clip track chính tham chiếu một nền canvas_color #rrggbbaa, track phủ thì không', () => {
    expect(content.materials.canvases).toEqual([
      expect.objectContaining({ type: 'canvas_color', color: '#ff8000ff', blur: 0, image: '' }),
      expect.objectContaining({ type: 'canvas_color', color: '#ff8000ff', blur: 0, image: '' }),
    ]);
    for (const segment of mainTrack.segments) {
      expect(segment.extra_material_refs.filter((id: string) => canvasIds.has(id))).toHaveLength(1);
    }
    expect(
      overlayTrack.segments[0].extra_material_refs.some((id: string) => canvasIds.has(id)),
    ).toBe(false);
  });

  it('không có màu nền thì không tạo material canvas', () => {
    expect(build().content.materials.canvases).toEqual([]);
  });
});

describe('buildDraftContent với tốc độ', () => {
  // Như mẫu CapCut 9.9.0.4252 tự lưu: video 2× dài 20 giây đọc 40 giây nguồn, nhạc 0,5×.
  const { content } = build({
    ...timeline,
    tracks: [
      { kind: 'media', clips: [{ assetId: 'v', startMs: 0, durationMs: 4000, speed: 2 }] },
      {
        kind: 'audio',
        clips: [{ assetId: 'm', startMs: 0, durationMs: 6000, sourceStartMs: 1000, speed: 0.5 }],
      },
    ],
  });
  const speedById = new Map(
    content.materials.speeds.map((speed: { id: string }) => [speed.id, speed]),
  );

  it('segment.speed, source_timerange = target × speed, material speed tham chiếu đầu tiên; giữ cao độ', () => {
    const [videoTrack, audioTrack] = content.tracks;

    expect(videoTrack.segments[0]).toMatchObject({
      speed: 2,
      target_timerange: { start: 0, duration: 4000000 },
      source_timerange: { start: 0, duration: 8000000 },
      is_tone_modify: false,
    });
    expect(audioTrack.segments[0]).toMatchObject({
      speed: 0.5,
      target_timerange: { start: 0, duration: 6000000 },
      source_timerange: { start: 1000000, duration: 3000000 },
    });
    expect(speedById.get(videoTrack.segments[0].extra_material_refs[0])).toEqual({
      id: videoTrack.segments[0].extra_material_refs[0],
      type: 'speed',
      speed: 2,
      mode: 0,
      curve_speed: null,
    });
    expect(speedById.get(audioTrack.segments[0].extra_material_refs[0])).toMatchObject({
      speed: 0.5,
    });
  });
});

describe('buildDraftContent với âm thanh', () => {
  const { content, meta, materialIds } = build();
  const [videoTrack, audioTrack] = content.tracks;
  const fadeById = new Map(
    content.materials.audio_fades.map((fade: { id: string }) => [fade.id, fade]),
  );

  it('nhạc thành material extract_music trỏ vào media/ của gói, không lẫn vào videos', () => {
    expect(
      content.materials.videos.map((video: { material_name: string }) => video.material_name),
    ).toEqual(['clip.mp4', 'clip.mp4']);
    expect(content.materials.audios).toEqual([
      expect.objectContaining({
        id: materialIds.get('m'),
        local_material_id: materialIds.get('m'),
        name: 'nhac.mp3',
        path: `${DRAFT_PATH_TOKEN}/media/nhac.mp3`,
        type: 'extract_music',
        category_name: 'local',
        duration: 32000000,
      }),
    ]);
  });

  it('track âm thanh có type audio, clip không có khung hình, âm lượng tuyến tính và fade micro-giây', () => {
    expect(content.tracks.map((track: { type: string }) => track.type)).toEqual(['video', 'audio']);
    const segment = audioTrack.segments[0];
    expect(segment).toMatchObject({
      material_id: materialIds.get('m'),
      target_timerange: { start: 1000000, duration: 20000000 },
      source_timerange: { start: 4000000, duration: 20000000 },
      volume: 0.5,
      clip: null,
      uniform_scale: null,
      hdr_settings: null,
    });
    const fades = segment.extra_material_refs.map((id: string) => fadeById.get(id)).filter(Boolean);
    expect(fades).toEqual([
      expect.objectContaining({
        type: 'audio_fade',
        fade_type: 0,
        fade_in_duration: 2000000,
        fade_out_duration: 3000000,
      }),
    ]);
  });

  it('tiếng của clip video cũng mang âm lượng và fade', () => {
    const segment = videoTrack.segments[0];
    expect(segment.volume).toBe(0.3);
    expect(segment.clip).not.toBeNull();
    expect(
      segment.extra_material_refs.map((id: string) => fadeById.get(id)).filter(Boolean),
    ).toEqual([expect.objectContaining({ fade_in_duration: 1000000, fade_out_duration: 0 })]);
  });

  it('clip video có fade dùng material riêng mang bản sao fade (CapCut bỏ fade nếu thiếu)', () => {
    const segment = videoTrack.segments[0];
    const fade = segment.extra_material_refs.map((id: string) => fadeById.get(id)).find(Boolean);
    const material = content.materials.videos.find(
      (video: { id: string }) => video.id === segment.material_id,
    );

    expect(segment.material_id).not.toBe(materialIds.get('v'));
    expect(material).toMatchObject({ material_name: 'clip.mp4', audio_fade: fade });
    expect(content.materials.videos).toHaveLength(2);
  });

  it('danh sách media ghi nhạc là music, không có kích thước', () => {
    const files = meta.draft_materials[0].value;
    expect(
      files.find((file: { extra_info: string }) => file.extra_info === 'nhac.mp3'),
    ).toMatchObject({
      metetype: 'music',
      file_Path: './media/nhac.mp3',
      duration: 32000000,
      width: 0,
      height: 0,
    });
  });
});

describe('buildDraftContent với chuyển cảnh', () => {
  const { content } = build({
    ...timeline,
    tracks: [
      {
        kind: 'media',
        clips: [
          {
            assetId: 'v',
            startMs: 0,
            durationMs: 3000,
            transition: {
              name: 'Mix',
              effectId: '6724845717472416269',
              categoryId: '2037709433',
              categoryName: 'Classic',
              isOverlap: true,
              durationMs: 500,
            },
          },
          { assetId: 'v', startMs: 3000, durationMs: 3000, sourceStartMs: 3000 },
        ],
      },
    ],
  });

  it('material transition như CapCut tự lưu, tham chiếu từ clip bên trái; vị trí clip giữ nguyên', () => {
    const [left, right] = content.tracks[0].segments;
    const transition = content.materials.transitions[0];

    expect(transition).toMatchObject({
      type: 'transition',
      name: 'Mix',
      effect_id: '6724845717472416269',
      resource_id: '6724845717472416269',
      third_resource_id: '6724845717472416269',
      duration: 500000,
      is_overlap: true,
      category_id: '2037709433',
      category_name: 'Classic',
      platform: 'all',
      source_platform: 1,
      path: '',
    });
    expect(left.extra_material_refs).toContain(transition.id);
    expect(right.extra_material_refs).not.toContain(transition.id);
    expect(left.target_timerange).toEqual({ start: 0, duration: 3000000 });
    expect(right.target_timerange).toEqual({ start: 3000000, duration: 3000000 });
  });
});

describe('buildDraftContent với kiểu chữ', () => {
  const textTimeline = (clip: Partial<TextClip>): Timeline => ({
    ...timeline,
    tracks: [
      {
        kind: 'text',
        clips: [{ text: 'Xin chào\nViệt Nam', startMs: 0, durationMs: 2000, ...clip }],
      },
    ],
  });
  const material = (clip: Partial<TextClip>) => {
    const text = build(textTimeline(clip)).content.materials.texts[0];
    return { ...text, content: JSON.parse(text.content) };
  };

  it('mặc định giữ như bản đã kiểm: căn giữa, không viền/nền/bóng, check_flag 7', () => {
    const text = material({});

    expect(text).toMatchObject({
      alignment: 1,
      line_spacing: 0.02,
      check_flag: 7,
      underline: false,
    });
    expect(text.background_style).toBeUndefined();
    expect(text.content.styles[0]).toMatchObject({ italic: false, underline: false, strokes: [] });
    expect(text.content.styles[0].shadows).toBeUndefined();
  });

  it('nghiêng, gạch chân, căn phải, giãn dòng, viền, nền, bóng như mẫu CapCut 9.9.0.4252', () => {
    const text = material({
      italic: true,
      underline: true,
      align: 'right',
      lineSpacing: 0.32,
      stroke: { color: '#000000', width: 0.06 },
      backgroundColor: '#FFDC00',
      shadow: true,
    });
    const style = text.content.styles[0];

    expect(text).toMatchObject({
      alignment: 2,
      line_spacing: 0.32,
      underline: true,
      check_flag: 63,
      border_color: '#000000',
      border_width: 0.06,
      background_style: 1,
      background_color: '#ffdc00',
      background_round_radius: 0.4,
    });
    expect(style).toMatchObject({
      italic: true,
      underline: true,
      useLetterColor: true,
      strokes: [{ alpha: 1, width: 0.06, content: { solid: { color: [0, 0, 0] } } }],
      shadows: [{ alpha: 0.65, angle: -45, distance: 8, feather: 0.15 }],
    });
  });

  it('font thư viện CapCut ghi theo resource id ở material và style', () => {
    const text = material({ font: { resourceId: '7540633113777540353', title: 'Montserrat' } });

    expect(text.font_resource_id).toBe('7540633113777540353');
    expect(text.fonts[0]).toMatchObject({
      resource_id: '7540633113777540353',
      effect_id: '7540633113777540353',
      title: 'Montserrat',
      category_id: 'preset',
      source_platform: 1,
    });
    expect(text.content.styles[0].font).toEqual({ path: '', id: '7540633113777540353' });
  });
});
