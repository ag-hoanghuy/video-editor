/**
 * Timeline đầu vào (trung gian). Web chỉ cần chuyển timeline của mình sang dạng này.
 * Mọi mốc thời gian tính bằng mili-giây; module tự đổi sang micro-giây của CapCut.
 */
export interface Timeline {
  /** Tên project = tên thư mục = tên hiển thị trong CapCut. Chỉ gồm A-Z a-z 0-9 _ - (tối đa 64 ký tự). */
  name: string;
  canvas: { width: number; height: number };
  /** Màu nền '#RRGGBB' sau clip track chính. Bỏ trống là nền đen mặc định. */
  background?: string;
  fps: number;
  assets: TimelineAsset[];
  /** Thứ tự mảng = thứ tự lớp: track đầu tiên nằm dưới cùng. */
  tracks: TimelineTrack[];
}

export interface TimelineAsset {
  id: string;
  type: 'video' | 'image' | 'audio';
  /** Đường dẫn tương đối tới file, do MediaSource giải quyết. Tên file (basename) phải duy nhất. */
  file: string;
  /** Bắt buộc với video và ảnh; tệp âm thanh không có kích thước. */
  width?: number;
  height?: number;
  /** Bắt buộc với video và âm thanh. */
  durationMs?: number;
}

export type TimelineTrack = MediaTrack | TextTrack | AudioTrack;

export interface MediaTrack {
  kind: 'media';
  name?: string;
  clips: MediaClip[];
}

export interface TextTrack {
  kind: 'text';
  name?: string;
  clips: TextClip[];
}

/** Track nhạc: chỉ chứa clip của asset âm thanh, CapCut hiện dưới track video. */
export interface AudioTrack {
  kind: 'audio';
  name?: string;
  clips: MediaClip[];
}

export interface MediaClip {
  assetId: string;
  startMs: number;
  /** Độ dài trên timeline. Đoạn nguồn dùng dài durationMs × speed. */
  durationMs: number;
  /** Dùng cho video và âm thanh: điểm bắt đầu cắt trong file nguồn. Mặc định 0. */
  sourceStartMs?: number;
  /**
   * Tốc độ 0,1..10 cho video và âm thanh, mặc định 1. Đã kiểm trên CapCut 9.9.0.4252: segment.speed,
   * materials.speeds[].speed, source_timerange = target × speed; is_tone_modify false là giữ cao độ.
   */
  speed?: number;
  /**
   * Hệ số tuyến tính, mặc định 0. Đã kiểm trên CapCut 9.9.0.4252: 1 hiện 0,0 dB, 0 hiện -∞ dB,
   * CapCut lưu -6 dB thành 0,501.
   */
  volume?: number;
  /** Fade tiếng đầu/cuối clip (video hoặc âm thanh). CapCut lưu ở materials.audio_fades. */
  fadeInMs?: number;
  fadeOutMs?: number;
  layout?: ClipLayout;
  /** Chuyển cảnh sang clip liền sau (chỉ trên track video chính), căn giữa điểm nối. */
  transition?: ClipTransition;
}

/**
 * Hiệu ứng chuyển cảnh trong thư viện CapCut (đã lấy mẫu trên CapCut 9.9.0.4252); máy chưa có hiệu
 * ứng trong bộ nhớ đệm thì CapCut tự tải lại theo effectId khi mở draft.
 */
export interface ClipTransition {
  name: string;
  effectId: string;
  categoryId: string;
  categoryName: string;
  /** true: hai clip chồng hình (hòa tan, xóa); false: chuyển nối tiếp. */
  isOverlap: boolean;
  durationMs: number;
}

/** Font trong thư viện CapCut (tải theo resourceId), không phải tệp font kèm gói. */
export interface TextFont {
  resourceId: string;
  title: string;
}

export interface TextClip {
  text: string;
  startMs: number;
  durationMs: number;
  /** Mặc định 10 (đã kiểm). */
  size?: number;
  /** '#RRGGBB'. Mặc định '#FFFFFF' (đã kiểm). */
  color?: string;
  /** Mặc định true (đã kiểm). */
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** Mặc định căn giữa. */
  align?: 'left' | 'center' | 'right';
  /** Khoảng cách dòng của CapCut (mặc định 0,02; giao diện CapCut "Line 5" lưu 0,25). */
  lineSpacing?: number;
  /** Viền chữ: width theo tỉ lệ cỡ chữ như CapCut (viền mảnh 0,06). */
  stroke?: { color: string; width: number };
  /** Hộp nền bo góc sau cả khối chữ. */
  backgroundColor?: string;
  shadow?: boolean;
  /** Thiếu là font hệ thống mặc định của CapCut. */
  font?: TextFont;
  layout?: Omit<ClipLayout, 'scale'>;
}

/** Đơn vị chuẩn hóa của CapCut: x, y thường trong khoảng -1..1, scale 1 = nguyên kích thước. */
export interface ClipLayout {
  scale?: number;
  x?: number;
  y?: number;
  /** Độ, dương là quay theo chiều kim đồng hồ. Mặc định 0. */
  rotation?: number;
  /** Độ trong suốt 0..1 (1 là đục). Mặc định 1. */
  alpha?: number;
  flipHorizontal?: boolean;
  flipVertical?: boolean;
}

/** Nguồn media: chỉ cần dung lượng để ghi vào draft, nội dung tệp do bên đóng gói tự lấy. */
export interface MediaSource {
  size(file: string): Promise<number>;
}

export interface CapcutPackageFile {
  path: string;
  data: Buffer | string;
}

export interface CapcutPackageMedia {
  path: string;
  /** Giá trị TimelineAsset.file để bên đóng gói tìm lại tệp gốc. */
  file: string;
}

/** Danh sách tệp của gói CapCut; ZIP do máy chủ hoặc trình duyệt ghép theo đúng các đường dẫn này. */
export interface CapcutPackage {
  files: CapcutPackageFile[];
  media: CapcutPackageMedia[];
}

export interface ExportOptions {
  /** Ảnh bìa JPEG của project (bắt buộc; web có thể tạo từ khung hình đầu). */
  cover: Buffer;
  mediaSource: MediaSource;
  /** Chỉ để test: cố định thời gian (micro-giây) và bộ sinh UUID. */
  nowUs?: number;
  idGenerator?: () => string;
}

export class CapcutExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CapcutExportError';
  }
}
