import type { ProjectClipTransform } from '@ag-go-video-editor/shared';
import { describe, expect, it } from 'vitest';
import type { PremiereSequence } from './premiere-sequence';
import { buildPremiereXml } from './premiere-xml';

const fullVolume = { volume: 1, fadeInFrames: 0, fadeOutFrames: 0 };

const sequence: PremiereSequence = {
  name: 'Phim <thử> & "giới thiệu"',
  packageName: 'Phim_thu-5cbf2d54',
  canvas: { width: 1920, height: 1080 },
  fps: 30,
  media: [
    {
      assetId: 'main-asset',
      file: 'chinh-8a199cbc.mp4',
      kind: 'video',
      width: 1920,
      height: 1080,
      durationFrames: 300,
      audio: { channels: 2, sampleRate: 48000 },
    },
    {
      assetId: 'vertical-asset',
      file: 'doc-4e41883d.mp4',
      kind: 'video',
      width: 1080,
      height: 1920,
      durationFrames: 300,
      audio: { channels: 1, sampleRate: 44100 },
    },
  ],
  tracks: [
    {
      kind: 'video',
      muted: false,
      items: [
        {
          type: 'media',
          assetId: 'main-asset',
          startFrame: 0,
          endFrame: 180,
          inFrame: 60,
          transform: { scale: 1, x: 0, y: 0 },
          audio: fullVolume,
        },
        {
          type: 'media',
          assetId: 'main-asset',
          startFrame: 180,
          endFrame: 240,
          inFrame: 0,
          transform: { scale: 1, x: 0, y: 0 },
          audio: fullVolume,
        },
      ],
    },
    {
      kind: 'video',
      muted: true,
      items: [
        {
          type: 'media',
          assetId: 'vertical-asset',
          startFrame: 30,
          endFrame: 150,
          inFrame: 0,
          transform: { scale: 0.4, x: 0.5, y: 0.5 },
          audio: fullVolume,
        },
      ],
    },
    {
      kind: 'video',
      muted: false,
      items: [
        {
          type: 'text',
          startFrame: 15,
          endFrame: 120,
          text: { content: 'Xin chào <A&B>', size: 10, color: '#FFCC00', bold: true },
          transform: { scale: 1, x: 0, y: -0.6 },
        },
      ],
    },
  ],
};

const count = (xml: string, pattern: string) => xml.split(pattern).length - 1;

describe('buildPremiereXml', () => {
  const xml = buildPremiereXml(sequence);

  it('tạo xmeml v4 với khung, fps, tổng thời lượng và tên đã escape', () => {
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<xmeml version="4">');
    expect(xml).toContain('<name>Phim &lt;thử&gt; &amp; &quot;giới thiệu&quot;</name>');
    expect(xml).toContain('<duration>240</duration>');
    expect(xml).toContain('<width>1920</width><height>1080</height>');
    expect(count(xml, '<clipitem ')).toBe(count(xml, '</clipitem>'));
    expect(count(xml, '<track>')).toBe(count(xml, '</track>'));
  });

  it('media dùng đường dẫn tương đối và chỉ khai báo đầy đủ một lần', () => {
    expect(count(xml, '<pathurl>media/chinh-8a199cbc.mp4</pathurl>')).toBe(1);
    expect(count(xml, '<file id="file-main-asset"/>')).toBe(3);
    expect(xml).toContain('<start>0</start><end>180</end><in>60</in><out>240</out>');
  });

  it('quy đổi thu phóng và vị trí theo kích thước gốc như Premiere đã đo', () => {
    // Video dọc 1080×1920 scale 0,4 → 0,4 × 0,5625 × 100; tâm lệch 480px ngang, 270px lên trên.
    expect(xml).toContain('<value>22.5</value>');
    expect(xml).toContain('<horiz>0.444444</horiz><vert>-0.140625</vert>');
  });

  it('track tắt tiếng hạ mức tiếng về 0, track thường thì không', () => {
    expect(count(xml, '<effectid>audiolevels</effectid>')).toBe(1);
    expect(count(xml, '<mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>')).toBe(
      3,
    );
  });

  it('chữ thành lớp chữ: nội dung escape, cỡ, màu, đậm, vị trí qua origin', () => {
    expect(xml).toContain('<value>Xin chào &lt;A&amp;B&gt;</value>');
    expect(xml).toContain(
      '<parameterid>fontsize</parameterid><name>Size</name><value>44.444444</value>',
    );
    expect(xml).toContain('<parameterid>fontstyle</parameterid><name>Style</name><value>2</value>');
    expect(xml).toContain('<red>255</red><green>204</green><blue>0</blue>');
    // y = -0,6 → 0,3 khung xuống dưới, cộng bù neo 0,65 × 10 / 108.
    expect(xml).toContain(
      '<parameterid>origin</parameterid><name>Origin</name><value><horiz>0</horiz><vert>0.360185</vert></value>',
    );
    expect(xml).not.toMatch(/<generatoritem[^]*?Basic Motion[^]*?<\/generatoritem>/);
  });

  it('chữ thường dùng kiểu 0 vì Premiere đọc 1 thành in nghiêng', () => {
    const plain = buildPremiereXml({
      ...sequence,
      tracks: [
        {
          kind: 'video',
          muted: false,
          items: [
            {
              type: 'text',
              startFrame: 0,
              endFrame: 30,
              text: { content: 'Thường', size: 20, color: '#FFFFFF', bold: false },
              transform: { scale: 1, x: -0.4, y: 0.5 },
            },
          ],
        },
      ],
    });

    expect(plain).toContain(
      '<parameterid>fontstyle</parameterid><name>Style</name><value>0</value>',
    );
    expect(plain).toContain('<horiz>-0.2</horiz><vert>-0.12963</vert>');
  });

  it('xoay vào Basic Motion, độ trong suốt thành bộ lọc Opacity; lật hai chiều thành xoay thêm 180°', () => {
    const styledItem = (transform: Partial<ProjectClipTransform>) => ({
      type: 'media' as const,
      assetId: 'main-asset',
      startFrame: 0,
      endFrame: 30,
      inFrame: 0,
      transform: { scale: 1, x: 0, y: 0, ...transform },
      audio: fullVolume,
    });
    const styled = (transform: Partial<ProjectClipTransform>) =>
      buildPremiereXml({
        ...sequence,
        tracks: [{ kind: 'video', muted: false, items: [styledItem(transform)] }],
      });
    const rotationParameter = (value: number) =>
      `<parameterid>rotation</parameterid><name>Rotation</name><value>${value}</value>`;

    const rotated = styled({ rotation: -30, opacity: 0.4 });
    expect(rotated).toContain(rotationParameter(-30));
    expect(rotated).toContain(
      '<effectid>opacity</effectid><effectcategory>motion</effectcategory><effecttype>motion</effecttype><mediatype>video</mediatype><parameter><parameterid>opacity</parameterid><name>opacity</name><value>40</value>',
    );
    expect(styled({ rotation: 10, flipX: true, flipY: true })).toContain(rotationParameter(190));

    const flippedOnce = styled({ flipX: true });
    expect(flippedOnce).not.toContain('<parameterid>rotation</parameterid>');
    expect(flippedOnce).not.toContain('Flip');
    expect(xml).not.toContain('<parameterid>rotation</parameterid>');
    expect(xml).not.toContain('<effectid>opacity</effectid>');
  });

  it('màu nền thành Color Matte phủ cả sequence ở track dưới cùng, link của clip dời lên một track', () => {
    const withBackground = buildPremiereXml({ ...sequence, background: '#FFCC00' });
    const firstTrack = withBackground.slice(
      withBackground.indexOf('<track>'),
      withBackground.indexOf('</track>'),
    );

    expect(firstTrack).toContain('<generatoritem id="clipitem-');
    expect(firstTrack).toContain('<name>Nền</name>');
    expect(firstTrack).toContain('<start>0</start><end>240</end><in>0</in><out>240</out>');
    expect(firstTrack).toContain(
      '<effectid>Color</effectid><effectcategory>Matte</effectcategory><effecttype>generator</effecttype>',
    );
    expect(firstTrack).toContain(
      '<parameterid>fillcolor</parameterid><name>Color</name><value><alpha>255</alpha><red>255</red><green>204</green><blue>0</blue></value>',
    );
    expect(withBackground).toContain(
      '<linkclipref>clipitem-1</linkclipref><mediatype>video</mediatype><trackindex>2</trackindex>',
    );
    expect(xml).toContain(
      '<linkclipref>clipitem-1</linkclipref><mediatype>video</mediatype><trackindex>1</trackindex>',
    );
    expect(xml).not.toContain('<effectid>Color</effectid>');
  });

  it('không có track tiếng khi media không có tiếng', () => {
    const silent = buildPremiereXml({
      ...sequence,
      media: sequence.media.map((item) => ({ ...item, audio: null })),
    });

    expect(silent).toContain('<audio><numOutputChannels>2</numOutputChannels></audio>');
    expect(silent).not.toContain('<link>');
  });

  describe('nhạc, âm lượng và fade', () => {
    const withMusic = buildPremiereXml({
      ...sequence,
      media: [
        ...sequence.media,
        {
          assetId: 'music',
          file: 'nhac-99999999.mp3',
          kind: 'audio',
          width: 0,
          height: 0,
          durationFrames: 960,
          audio: { channels: 1, sampleRate: 44100 },
        },
      ],
      tracks: [
        {
          kind: 'video',
          muted: false,
          items: [
            {
              type: 'media',
              assetId: 'main-asset',
              startFrame: 0,
              endFrame: 180,
              inFrame: 60,
              transform: { scale: 1, x: 0, y: 0 },
              audio: { volume: 0.25, fadeInFrames: 30, fadeOutFrames: 0 },
            },
          ],
        },
        {
          kind: 'audio',
          muted: false,
          items: [
            {
              type: 'media',
              assetId: 'music',
              startFrame: 30,
              endFrame: 630,
              inFrame: 120,
              transform: { scale: 1, x: 0, y: 0 },
              audio: { volume: 0.5, fadeInFrames: 60, fadeOutFrames: 90 },
            },
          ],
        },
        {
          kind: 'audio',
          muted: true,
          items: [
            {
              type: 'media',
              assetId: 'music',
              startFrame: 700,
              endFrame: 760,
              inFrame: 0,
              transform: { scale: 1, x: 0, y: 0 },
              audio: { volume: 0.5, fadeInFrames: 30, fadeOutFrames: 0 },
            },
          ],
        },
      ],
    });

    it('tệp nhạc chỉ khai báo phần tiếng, khai báo đầy đủ một lần rồi tham chiếu', () => {
      expect(withMusic).toContain(
        '<file id="file-music"><name>nhac-99999999.mp3</name><pathurl>media/nhac-99999999.mp3</pathurl><rate><timebase>30</timebase><ntsc>FALSE</ntsc></rate><duration>960</duration><media><audio><samplecharacteristics><depth>16</depth><samplerate>44100</samplerate></samplecharacteristics><channelcount>1</channelcount></audio></media></file>',
      );
      expect(count(withMusic, '<file id="file-music"/>')).toBe(1);
      expect(count(withMusic, '<track>')).toBe(4);
      expect(withMusic).toContain('<duration>760</duration>');
    });

    it('Audio Levels mang âm lượng tuyến tính và keyframe fade theo khung hình nguồn', () => {
      expect(withMusic).toContain(
        '<valuemax>3.98109</valuemax><value>0.5</value><keyframe><when>120</when><value>0</value></keyframe><keyframe><when>180</when><value>0.5</value></keyframe><keyframe><when>630</when><value>0.5</value></keyframe><keyframe><when>720</when><value>0</value></keyframe>',
      );
      expect(withMusic).toContain(
        '<value>0.25</value><keyframe><when>60</when><value>0</value></keyframe><keyframe><when>90</when><value>0.25</value></keyframe></parameter>',
      );
    });

    it('track nhạc tắt tiếng hạ mức về 0, không kèm keyframe', () => {
      expect(withMusic).toContain(
        '<start>700</start><end>760</end><in>0</in><out>60</out><file id="file-music"/><sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack><filter><effect><name>Audio Levels</name><effectid>audiolevels</effectid><effectcategory>audiolevels</effectcategory><effecttype>audiolevels</effecttype><mediatype>audio</mediatype><parameter><parameterid>level</parameterid><name>Level</name><valuemin>0</valuemin><valuemax>3.98109</valuemax><value>0</value></parameter>',
      );
    });
  });
});

describe('buildPremiereXml với tốc độ', () => {
  // Như mẫu Premiere 27.0.1 tự xuất: video 40 giây (1200 khung) chạy 2× dài 600 khung trên timeline.
  const fast: PremiereSequence = {
    ...sequence,
    media: [{ ...sequence.media[0]!, durationFrames: 1200 }],
    tracks: [
      {
        kind: 'video',
        muted: false,
        items: [
          {
            type: 'media',
            assetId: 'main-asset',
            startFrame: 0,
            endFrame: 300,
            inFrame: 120,
            speed: 2,
            transform: { scale: 1, x: 0, y: 0 },
            audio: { volume: 1, fadeInFrames: 0, fadeOutFrames: 30 },
          },
        ],
      },
    ],
  };
  const xml = buildPremiereXml(fast);

  it('duration, in, out của clip theo khung đã chia tốc độ; file giữ độ dài nguồn', () => {
    expect(
      count(
        xml,
        '<duration>600</duration><rate><timebase>30</timebase><ntsc>FALSE</ntsc></rate><start>0</start><end>300</end><in>60</in><out>360</out>',
      ),
    ).toBe(2);
    expect(xml).toContain('<duration>1200</duration><media>');
  });

  it('Time Remap: speed theo phần trăm, graphdict từ (0, 0) tới (600, 1200) cho cả hình và tiếng', () => {
    expect(count(xml, '<effectid>timeremap</effectid>')).toBe(2);
    expect(xml).toContain(
      '<mediatype>video</mediatype><parameter authoringApp="PremierePro"><parameterid>variablespeed</parameterid>',
    );
    expect(xml).toContain(
      '<mediatype>audio</mediatype><parameter authoringApp="PremierePro"><parameterid>variablespeed</parameterid>',
    );
    expect(xml).toContain(
      '<parameterid>speed</parameterid><name>speed</name><valuemin>-100000</valuemin><valuemax>100000</valuemax><value>200</value>',
    );
    expect(xml).toContain(
      '<keyframe><when>0</when><value>0</value><speedvirtualkf>TRUE</speedvirtualkf><speedkfin>TRUE</speedkfin></keyframe><keyframe><when>600</when><value>1200</value>',
    );
  });

  it('keyframe fade vẫn theo khung nguồn: fade out 30 khung timeline = 60 khung nguồn ở cuối đoạn 120–720', () => {
    expect(xml).toContain(
      '<keyframe><when>660</when><value>1</value></keyframe><keyframe><when>720</when><value>0</value></keyframe>',
    );
  });

  it('clip 1× không có Time Remap', () => {
    expect(buildPremiereXml(sequence)).not.toContain('timeremap');
  });
});

describe('buildPremiereXml với kiểu chữ', () => {
  const textXml = (text: PremiereSequence['tracks'][number]['items'][number]) =>
    buildPremiereXml({ ...sequence, tracks: [{ kind: 'video', muted: false, items: [text] }] });
  const styled = textXml({
    type: 'text',
    startFrame: 0,
    endFrame: 30,
    text: {
      content: 'dòng một\ndòng hai',
      size: 10,
      color: '#FFFFFF',
      bold: true,
      italic: true,
      align: 'right',
      textCase: 'title',
      font: 'montserrat',
    },
    transform: { scale: 1, x: 0, y: 0 },
  });

  it('xuống dòng ghi &#13; (Premiere nối dính dòng nếu là LF), chữ hoa áp vào nội dung', () => {
    expect(styled).toContain('<value>Dòng Một&#13;Dòng Hai</value>');
    expect(styled).toContain('<name>Dòng Một Dòng Hai</name>');
  });

  it('đậm nghiêng là kiểu 3, căn phải là 3, font theo tên PostScript', () => {
    expect(styled).toContain(
      '<parameterid>fontstyle</parameterid><name>Style</name><value>3</value>',
    );
    expect(styled).toContain(
      '<parameterid>fontalign</parameterid><name>Alignment</name><value>3</value>',
    );
    expect(styled).toContain(
      '<parameterid>fontname</parameterid><name>Font</name><value>Montserrat-Regular</value>',
    );
  });

  it('nghiêng không đậm là kiểu 1, căn trái là 1; không chọn font thì Arial', () => {
    const italic = textXml({
      type: 'text',
      startFrame: 0,
      endFrame: 30,
      text: { content: 'A', size: 10, color: '#FFFFFF', bold: false, italic: true, align: 'left' },
      transform: { scale: 1, x: 0, y: 0 },
    });

    expect(italic).toContain(
      '<parameterid>fontstyle</parameterid><name>Style</name><value>1</value>',
    );
    expect(italic).toContain(
      '<parameterid>fontalign</parameterid><name>Alignment</name><value>1</value>',
    );
    expect(italic).toContain(
      '<parameterid>fontname</parameterid><name>Font</name><value>Arial</value>',
    );
  });
});

describe('buildPremiereXml với chuyển cảnh', () => {
  const media = (
    assetId: string,
    startFrame: number,
    endFrame: number,
    inFrame: number,
    transitionOut?: PremiereSequence['tracks'][number]['items'][number] extends infer Item
      ? Item extends { type: 'media'; transitionOut?: infer T }
        ? T
        : never
      : never,
  ) => ({
    type: 'media' as const,
    assetId,
    startFrame,
    endFrame,
    inFrame,
    transform: { scale: 1, x: 0, y: 0 },
    audio: fullVolume,
    ...(transitionOut ? { transitionOut } : {}),
  });
  const xml = buildPremiereXml({
    ...sequence,
    media: [
      ...sequence.media,
      {
        assetId: 'image-asset',
        file: 'anh-1234.png',
        kind: 'image',
        width: 800,
        height: 600,
        durationFrames: 324000,
        audio: null,
      },
    ],
    tracks: [
      {
        kind: 'video',
        muted: false,
        items: [
          media('main-asset', 0, 90, 30, { type: 'fade-black', halfFrames: 15 }),
          media('image-asset', 90, 180, 0, { type: 'wipe', halfFrames: 9 }),
          media('main-asset', 180, 270, 60, { type: 'slide', halfFrames: 6 }),
          media('main-asset', 270, 300, 60),
        ],
      },
    ],
  });

  it('transitionitem căn giữa điểm nối, cutPointTicks là nửa thời lượng theo tick của Premiere', () => {
    expect(xml).toContain(
      '<transitionitem><start>75</start><end>105</end><alignment>center</alignment><cutPointTicks>127008000000</cutPointTicks>',
    );
    expect(xml).toContain('<start>171</start><end>189</end>');
  });

  it('clip hai bên ghi start/end -1 và in/out kéo thêm nửa chuyển cảnh; ảnh dời điểm vào để không âm', () => {
    expect(xml).toContain('<start>0</start><end>-1</end><in>30</in><out>135</out>');
    expect(xml).toContain('<start>-1</start><end>-1</end><in>0</in><out>114</out>');
    expect(xml).toContain('<start>-1</start><end>-1</end><in>51</in><out>156</out>');
    expect(xml).toContain('<start>-1</start><end>300</end><in>54</in><out>90</out>');
  });

  it('mờ qua màu là Dip to Color Dissolve, xóa là Edge Wipe; trượt rơi về Cross Dissolve', () => {
    expect(xml).toContain('<effectid>Dip to Color Dissolve</effectid>');
    expect(xml).toContain(
      '<parameterid>dipcolor</parameterid><name>Color</name><value><alpha>255</alpha><red>0</red><green>0</green><blue>0</blue></value>',
    );
    expect(xml).toContain('<effectid>Edge Wipe</effectid><effectcategory>Wipe</effectcategory>');
    expect(xml).toContain('<parameterid>directionofwipe</parameterid>');
    expect(xml).toContain('<effectid>Cross Dissolve</effectid>');
  });

  it('link đếm cả transitionitem trong clipindex như Premiere tự xuất', () => {
    expect(xml).toContain(
      '<linkclipref>clipitem-3</linkclipref><mediatype>video</mediatype><trackindex>1</trackindex><clipindex>5</clipindex>',
    );
  });
});
