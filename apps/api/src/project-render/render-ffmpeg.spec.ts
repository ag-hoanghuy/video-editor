import { describe, expect, it } from 'vitest';
import { atempoFilters, buildRenderArguments } from './render-ffmpeg';
import type { RenderAudioSettings, RenderMediaLayer, RenderPlan } from './render-plan';

const fullVolume: RenderAudioSettings = { volume: 1, fadeIn: 0, fadeOut: 0 };

const plan: RenderPlan = {
  canvas: { width: 1920, height: 1080 },
  background: '#000000',
  fps: 30,
  durationSeconds: 6.5,
  assetIds: ['main', 'silent', 'image', 'music', 'sfx'],
  tracks: [
    {
      muted: false,
      layers: [
        {
          type: 'media',
          assetId: 'main',
          kind: 'video',
          start: 0,
          duration: 4,
          sourceStart: 1.25,
          speed: 1,
          transform: { scale: 1, x: 0, y: 0 },
          audio: { volume: 0.5, fadeIn: 1, fadeOut: 0.5 },
        },
        {
          type: 'media',
          assetId: 'silent',
          kind: 'video',
          start: 4,
          duration: 2.5,
          sourceStart: 0,
          speed: 1,
          transform: { scale: 1, x: 0, y: 0 },
          audio: fullVolume,
        },
      ],
    },
    {
      muted: false,
      layers: [
        {
          type: 'text',
          start: 1,
          duration: 2,
          text: { content: 'Chào', size: 10, color: '#FFFFFF', bold: false },
          transform: { scale: 1, x: 0, y: 0 },
        },
      ],
    },
    {
      muted: true,
      layers: [
        {
          type: 'media',
          assetId: 'image',
          kind: 'image',
          start: 2,
          duration: 3,
          sourceStart: 0,
          speed: 1,
          transform: { scale: 0.4, x: 0.5, y: 0.5 },
          audio: fullVolume,
        },
        {
          type: 'media',
          assetId: 'main',
          kind: 'video',
          start: 5,
          duration: 1,
          sourceStart: 0,
          speed: 1,
          transform: { scale: 0.5, x: -0.5, y: 0 },
          audio: fullVolume,
        },
      ],
    },
    {
      muted: false,
      layers: [
        {
          type: 'audio',
          assetId: 'music',
          start: 1,
          duration: 5,
          sourceStart: 10,
          speed: 1,
          audio: { volume: 1, fadeIn: 2, fadeOut: 0 },
        },
      ],
    },
    {
      muted: true,
      layers: [
        {
          type: 'audio',
          assetId: 'sfx',
          start: 0,
          duration: 2,
          sourceStart: 0,
          speed: 1,
          audio: fullVolume,
        },
      ],
    },
  ],
};

const args = buildRenderArguments(
  plan,
  {
    mediaFiles: new Map([
      ['main', 'media/main.mp4'],
      ['silent', 'media/silent.mp4'],
      ['image', 'media/logo.png'],
      ['music', 'media/nhac.mp3'],
      ['sfx', 'media/sfx.wav'],
    ]),
    audioAssetIds: new Set(['main']),
    subtitleFiles: new Map([[1, 'text-1.ass']]),
    outputFile: 'output.mp4',
  },
  2,
);
const filters = args[args.indexOf('-filter_complex') + 1]?.split(';') ?? [];

describe('buildRenderArguments', () => {
  it('mỗi clip là một input: video nhảy tới điểm cắt, ảnh lặp đủ thời lượng; giới hạn luồng', () => {
    expect(args.join(' ')).toContain(
      '-threads 1 -ss 1.25 -t 4 -i media/main.mp4 -threads 1 -ss 0 -t 2.5 -i media/silent.mp4 -loop 1 -framerate 30 -t 3 -i media/logo.png -threads 1 -ss 0 -t 1 -i media/main.mp4 -ss 10 -t 5 -i media/nhac.mp3 -filter_complex_threads 2 -filter_complex',
    );
  });

  it('nền đen đúng khung và thời lượng, xuất H.264/AAC mở nhanh', () => {
    expect(filters[0]).toBe('color=c=0x000000:s=1920x1080:r=30:d=6.5[base]');
    expect(args.slice(args.indexOf('-map')).join(' ')).toBe(
      '-map [videoOut] -map [audioOut] -t 6.5 -r 30 -threads 2 -c:v libx264 -preset veryfast -crf 21 -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart output.mp4',
    );
  });

  it('thu phóng vừa khung nhân scale và đặt tâm theo x, y (y dương là lên trên)', () => {
    expect(filters).toContain(
      '[2:v]scale=w=768:h=432:force_original_aspect_ratio=decrease,setsar=1,setpts=PTS-STARTPTS+2/TB[layer2]',
    );
    expect(filters).toContain(
      "[text1][layer2]overlay=x=1440-w/2:y=270-h/2:eof_action=pass:enable='gte(t,2)*lt(t,5)'[video2]",
    );
    expect(filters).toContain(
      "[video2][layer3]overlay=x=480-w/2:y=540-h/2:eof_action=pass:enable='gte(t,5)*lt(t,6)'[video3]",
    );
  });

  it('chữ của track vẽ sau media cùng track, trước các track phía trên', () => {
    expect(filters).toContain('[video1]ass=filename=text-1.ass[text1]');
    expect(filters.indexOf('[video1]ass=filename=text-1.ass[text1]')).toBeLessThan(
      filters.findIndex((filter) => filter.includes('[layer2]overlay')),
    );
  });

  it('trộn tiếng video có tiếng và nhạc trên track không tắt tiếng, kèm âm lượng và fade', () => {
    expect(filters).toContain(
      '[0:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=0.5,afade=t=in:st=0:d=1,afade=t=out:st=3.5:d=0.5,adelay=delays=0:all=1[audio0]',
    );
    expect(filters).toContain(
      '[4:a]aformat=sample_rates=48000:channel_layouts=stereo,afade=t=in:st=0:d=2,adelay=delays=1000:all=1[audio4]',
    );
    expect(filters.some((filter) => filter.startsWith('[1:a]'))).toBe(false);
    expect(filters.some((filter) => filter.startsWith('[3:a]'))).toBe(false);
    expect(args).not.toContain('media/sfx.wav');
    expect(filters.at(-1)).toBe(
      '[silence][audio0][audio4]amix=inputs=3:duration=first:normalize=0[audioOut]',
    );
  });

  it('màu nền dự án; lật, độ trong suốt rồi xoay quanh tâm với góc trống trong suốt', () => {
    const styled = buildRenderArguments(
      {
        ...plan,
        background: '#FFCC00',
        tracks: [
          {
            muted: false,
            layers: [
              {
                type: 'media',
                assetId: 'image',
                kind: 'image',
                start: 0,
                duration: 2,
                sourceStart: 0,
                speed: 1,
                transform: { scale: 0.5, x: 0, y: 0, rotation: 90, flipX: true, opacity: 0.4 },
                audio: fullVolume,
              },
              {
                type: 'media',
                assetId: 'image',
                kind: 'image',
                start: 2,
                duration: 2,
                sourceStart: 0,
                speed: 1,
                transform: { scale: 0.5, x: 0, y: 0, flipY: true },
                audio: fullVolume,
              },
            ],
          },
        ],
      },
      {
        mediaFiles: new Map([['image', 'media/logo.png']]),
        audioAssetIds: new Set(),
        subtitleFiles: new Map(),
        outputFile: 'output.mp4',
      },
      2,
    );
    const styledFilters = styled[styled.indexOf('-filter_complex') + 1]?.split(';') ?? [];

    expect(styledFilters[0]).toBe('color=c=0xFFCC00:s=1920x1080:r=30:d=6.5[base]');
    expect(styledFilters).toContain(
      '[0:v]scale=w=960:h=540:force_original_aspect_ratio=decrease,setsar=1,hflip,format=rgba,colorchannelmixer=aa=0.4,rotate=1.5708:ow=rotw(1.5708):oh=roth(1.5708):c=none,setpts=PTS-STARTPTS+0/TB[layer0]',
    );
    expect(styledFilters).toContain(
      '[1:v]scale=w=960:h=540:force_original_aspect_ratio=decrease,setsar=1,vflip,setpts=PTS-STARTPTS+2/TB[layer1]',
    );
  });
});

describe('tốc độ clip trong MP4', () => {
  // Video 2× dài 3 giây trên timeline (đọc 6 giây nguồn), nhạc 0,25× dài 4 giây (đọc 1 giây nguồn).
  const speedPlan: RenderPlan = {
    ...plan,
    durationSeconds: 4,
    tracks: [
      {
        muted: false,
        layers: [
          {
            type: 'media',
            assetId: 'main',
            kind: 'video',
            start: 0,
            duration: 3,
            sourceStart: 2,
            speed: 2,
            transform: { scale: 1, x: 0, y: 0 },
            audio: { volume: 1, fadeIn: 0, fadeOut: 1 },
          },
        ],
      },
      {
        muted: false,
        layers: [
          {
            type: 'audio',
            assetId: 'music',
            start: 0,
            duration: 4,
            sourceStart: 10,
            speed: 0.25,
            audio: fullVolume,
          },
        ],
      },
    ],
  };
  const speedArgs = buildRenderArguments(
    speedPlan,
    {
      mediaFiles: new Map([
        ['main', 'media/main.mp4'],
        ['music', 'media/nhac.mp3'],
      ]),
      audioAssetIds: new Set(['main']),
      subtitleFiles: new Map(),
      outputFile: 'output.mp4',
    },
    2,
  );
  const speedFilters = speedArgs[speedArgs.indexOf('-filter_complex') + 1]?.split(';') ?? [];

  it('input đọc đoạn nguồn = độ dài trên timeline × tốc độ', () => {
    expect(speedArgs.join(' ')).toContain(
      '-threads 1 -ss 2 -t 6 -i media/main.mp4 -ss 10 -t 1 -i media/nhac.mp3',
    );
  });

  it('hình nén mốc thời gian theo tốc độ; enable vẫn theo độ dài trên timeline', () => {
    expect(speedFilters).toContain(
      '[0:v]scale=w=1920:h=1080:force_original_aspect_ratio=decrease,setsar=1,setpts=(PTS-STARTPTS)/2+0/TB[layer0]',
    );
    expect(speedFilters.some((filter) => filter.includes("enable='gte(t,0)*lt(t,3)'"))).toBe(true);
  });

  it('tiếng đổi tốc độ bằng atempo (giữ cao độ) trước fade tính theo timeline', () => {
    expect(speedFilters).toContain(
      '[0:a]aformat=sample_rates=48000:channel_layouts=stereo,atempo=2,afade=t=out:st=2:d=1,adelay=delays=0:all=1[audio0]',
    );
    expect(speedFilters).toContain(
      '[1:a]aformat=sample_rates=48000:channel_layouts=stereo,atempo=0.5,atempo=0.5,adelay=delays=0:all=1[audio1]',
    );
  });

  it('atempo tách thành chuỗi trong 0,5..2 và nhân lại đúng tốc độ', () => {
    const product = (filters: string[]) =>
      filters.reduce((value, filter) => value * Number(filter.split('=')[1]), 1);

    expect(atempoFilters(1)).toEqual([]);
    expect(atempoFilters(0.1)).toEqual(['atempo=0.5', 'atempo=0.5', 'atempo=0.5', 'atempo=0.8']);
    expect(atempoFilters(10)).toEqual(['atempo=2', 'atempo=2', 'atempo=2', 'atempo=1.25']);
    expect(product(atempoFilters(0.1))).toBeCloseTo(0.1);
    expect(product(atempoFilters(7.3))).toBeCloseTo(7.3);
  });
});

describe('chuyển cảnh trong MP4', () => {
  const layer = (assetId: string, start: number, changes: Partial<RenderMediaLayer>) => ({
    type: 'media' as const,
    assetId,
    kind: 'video' as const,
    start,
    duration: 3,
    sourceStart: 5,
    speed: 1,
    transform: { scale: 1, x: 0, y: 0 },
    audio: { volume: 1, fadeIn: 0, fadeOut: 0 },
    ...changes,
  });
  const transitionPlan: RenderPlan = {
    canvas: { width: 1280, height: 720 },
    background: '#204060',
    fps: 30,
    durationSeconds: 12,
    assetIds: ['a', 'b', 'c', 'd'],
    tracks: [
      {
        muted: false,
        layers: [
          layer('a', 0, {
            transitionOut: { type: 'wipe', duration: 1 },
            extension: { before: 0, after: 0.5, padBefore: 0, padAfter: 0 },
          }),
          layer('b', 3, {
            sourceStart: 0.2,
            transitionOut: { type: 'fade-white', duration: 1 },
            extension: { before: 0.5, after: 0, padBefore: 0.3, padAfter: 0 },
          }),
          layer('c', 6, {}),
          layer('d', 9, {}),
        ],
      },
    ],
  };
  const transitionArgs = buildRenderArguments(
    transitionPlan,
    {
      mediaFiles: new Map([
        ['a', 'a.mp4'],
        ['b', 'b.mp4'],
        ['c', 'c.mp4'],
        ['d', 'd.mp4'],
      ]),
      audioAssetIds: new Set(['a', 'b']),
      subtitleFiles: new Map(),
      outputFile: 'out.mp4',
    },
    2,
  );
  const transitionFilters =
    transitionArgs[transitionArgs.indexOf('-filter_complex') + 1]?.split(';') ?? [];

  it('đọc thêm nguồn cho phần chạy chuyển cảnh; thiếu nguồn thì đứng khung bằng tpad', () => {
    expect(transitionArgs.join(' ')).toContain('-ss 5 -t 3.5 -i a.mp4');
    expect(transitionArgs.join(' ')).toContain('-ss 0 -t 3.2 -i b.mp4');
    expect(
      transitionFilters.some((filter) =>
        filter.includes('tpad=start_duration=0.3:start_mode=clone'),
      ),
    ).toBe(true);
  });

  it('mỗi cảnh dựng trên khung đặc màu nền rồi nối bằng xfade hoặc concat kèm fade màu', () => {
    expect(transitionFilters).toContain('color=c=0x204060:s=1280x720:r=30:d=3.5[gbase0]');
    expect(transitionFilters).toContain(
      '[gclip0][gclip1]xfade=transition=wiperight:duration=1:offset=2.5[gjoin1]',
    );
    expect(
      transitionFilters.some(
        (filter) =>
          filter.startsWith('[gbase1][glayer1]') &&
          filter.includes('fade=t=out:st=3:d=0.5:color=white'),
      ),
    ).toBe(true);
    expect(
      transitionFilters.some(
        (filter) =>
          filter.startsWith('[gbase2][glayer2]') &&
          filter.includes('fade=t=in:st=0:d=0.5:color=white'),
      ),
    ).toBe(true);
    expect(transitionFilters).toContain('[gjoin1][gclip2]concat=n=2:v=1:a=0,settb=1/30[gjoin2]');
  });

  it('nhóm chuyển cảnh phủ lên khung đúng vị trí; clip không có chuyển cảnh dựng như cũ', () => {
    expect(transitionFilters).toContain(
      "[base][group3]overlay=x=0:y=0:eof_action=pass:enable='gte(t,0)*lt(t,9)'[video3]",
    );
    expect(
      transitionFilters.some((filter) => filter.startsWith('[3:v]') && filter.endsWith('[layer4]')),
    ).toBe(true);
  });

  it('tiếng chỉ lấy đúng đoạn của clip dù input đọc thêm nguồn', () => {
    expect(transitionFilters).toContain(
      '[0:a]atrim=start=0:duration=3,asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo,adelay=delays=0:all=1[audio0]',
    );
    expect(transitionFilters).toContain(
      '[1:a]atrim=start=0.2:duration=3,asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo,adelay=delays=3000:all=1[audio1]',
    );
  });
});
