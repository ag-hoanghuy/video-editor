export interface HealthResponse {
  status: 'ok';
}

export type VideoContentType = 'video/mp4';
export type AssetVideoContentType = VideoContentType | 'video/quicktime';
export type AssetImageContentType = 'image/jpeg' | 'image/png' | 'image/webp';
export type AssetAudioContentType = 'audio/mpeg' | 'audio/wav' | 'audio/mp4' | 'audio/aac';
export type AssetContentType =
  AssetVideoContentType | AssetImageContentType | AssetAudioContentType;
export type AssetKind = 'video' | 'image' | 'audio';
export type AssetStatus = 'uploading' | 'ready' | 'failed';
export type AssetProxyStatus = 'not_needed' | 'pending' | 'ready' | 'failed';
export type AssetUploadMode = 'single' | 'multipart';

export interface CreateAssetUploadUrlRequest {
  filename: string;
  contentType: VideoContentType;
}

export interface CreateAssetUploadSessionRequest {
  filename: string;
  contentType: AssetContentType;
  sizeBytes: number;
  fingerprint: string;
  // Dự án nhận tệp: mỗi dự án có thư viện riêng.
  projectId: string;
}

export interface AssetUploadSessionResponse {
  assetId: string;
  mode: AssetUploadMode;
  partSize: number;
  partCount: number;
  completedPartNumbers: number[];
  uploadUrl: string | null;
  expiresIn: number;
}

export interface CreateAssetUploadPartUrlsRequest {
  partNumbers: number[];
}

export interface AssetUploadPartUrl {
  partNumber: number;
  uploadUrl: string;
}

export interface AssetUploadPartUrlsResponse {
  parts: AssetUploadPartUrl[];
  expiresIn: number;
}

export interface AssetResponse {
  id: string;
  kind: AssetKind;
  filename: string;
  contentType: AssetContentType;
  sizeBytes: number;
  status: AssetStatus;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  videoCodec: string | null;
  contentUrl: string | null;
  thumbnailUrl: string | null;
  previewUrl: string | null;
  proxyStatus: AssetProxyStatus | null;
  // Các dự án có tệp này trong thư viện.
  projectIds: string[];
  createdAt: string;
}

export interface ListAssetsResponse {
  assets: AssetResponse[];
}

// Thêm tệp đã tải lên (ở dự án khác) vào thư viện dự án, không tải lại.
export interface AddProjectAssetsRequest {
  assetIds: string[];
}

// deleted: tệp không còn dự án nào giữ nên đã xóa hẳn khỏi kho lưu trữ.
export interface RemoveProjectAssetResponse {
  deleted: boolean;
}

export interface CreateAssetUploadUrlResponse {
  assetId: string;
  objectKey: string;
  uploadUrl: string;
  expiresIn: number;
}

export interface GetAssetPlaybackUrlResponse {
  assetId: string;
  playbackUrl: string;
  expiresIn: number;
}

export interface VideoTrimInstruction {
  start: number;
  end: number;
}

export interface CreateRenderRequest {
  assetId: string;
  trim: VideoTrimInstruction;
}

export interface CreateRenderResponse {
  renderId: string;
  status: 'completed';
  outputKey: string;
}

export interface GetRenderPlaybackUrlResponse {
  renderId: string;
  playbackUrl: string;
  expiresIn: number;
}

export type ProjectRenderStatus =
  'queued' | 'preparing' | 'rendering' | 'completed' | 'failed' | 'cancelled';

// Cạnh ngắn tối đa của video xuất; khung nhỏ hơn thì giữ nguyên, không phóng to.
export type ProjectRenderResolution = 1080 | 720;

export interface StartProjectRenderRequest {
  resolution: ProjectRenderResolution;
}

// progress 0..1; tệp MP4 chỉ giữ tạm trên máy chủ nên sizeBytes có khi status là completed.
export interface ProjectRenderResponse {
  id: string;
  status: ProjectRenderStatus;
  // Vị trí trong hàng đợi (1 là lượt kế tiếp); null khi không còn chờ.
  queuePosition: number | null;
  progress: number;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  fileName: string;
  sizeBytes: number | null;
  error: string | null;
}

// Gói CapCut/Premiere để trình duyệt tự ghép ZIP: tệp nhỏ gửi kèm, media tải thẳng từ R2 qua URL ký.
export interface ProjectExportPackageFile {
  path: string;
  contentBase64: string;
}

export interface ProjectExportPackageMedia {
  path: string;
  url: string;
  sizeBytes: number;
}

export interface ProjectExportPackageResponse {
  fileName: string;
  files: ProjectExportPackageFile[];
  media: ProjectExportPackageMedia[];
}

export type ProjectClipKind = 'video' | 'image' | 'text' | 'audio';
// Track không ghi kind là track hình (video/ảnh/chữ); track âm thanh chỉ chứa clip âm thanh.
export type ProjectTrackKind = 'audio';

// Quy ước giống CapCut: x, y chuẩn hóa -1..1 quanh tâm khung (y dương là lên trên), scale 1 = vừa khung.
export interface ProjectClipTransform {
  scale: number;
  x: number;
  y: number;
  // Độ, dương là quay theo chiều kim đồng hồ như CapCut/Premiere; thiếu là 0.
  rotation?: number;
  // Lật quanh tâm clip; thiếu là không lật.
  flipX?: boolean;
  flipY?: boolean;
  // 0..1, 1 là đục hoàn toàn; thiếu là 1.
  opacity?: number;
}

export type ProjectTextAlign = 'left' | 'center' | 'right';
// none: giữ như đã gõ; title: viết hoa chữ đầu mỗi từ.
export type ProjectTextCase = 'none' | 'upper' | 'lower' | 'title';

// Các trường thêm sau đều tùy chọn để dự án cũ mở được; thiếu là giá trị mặc định ghi ở từng trường.
export interface ProjectTextStyle {
  content: string;
  size: number;
  color: string;
  bold: boolean;
  // id trong projectTextFonts; thiếu là font mặc định.
  font?: string;
  italic?: boolean;
  underline?: boolean;
  // Thiếu là căn giữa.
  align?: ProjectTextAlign;
  // Thiếu là 'none'.
  textCase?: ProjectTextCase;
  // Khoảng cách dòng theo bội số cỡ chữ; thiếu là 1,2.
  lineHeight?: number;
  // Viền chữ: màu '#RRGGBB' và độ dày theo tỉ lệ cỡ chữ.
  strokeColor?: string;
  strokeWidth?: number;
  // Hộp nền phía sau cả khối chữ.
  backgroundColor?: string;
  // Bóng đổ đen mờ về phía dưới bên phải.
  shadow?: boolean;
}

export interface ProjectTextFont {
  id: string;
  label: string;
  // Tên họ font nằm trong tệp (CSS font-family, ASS \fn).
  family: string;
  regular: string;
  // Font không có bản đậm riêng thì trình duyệt và libass tự làm đậm.
  bold?: string;
}

// Font tiếng Việt (OFL) đi kèm máy chủ ở apps/api/fonts.
export const projectTextFonts: readonly ProjectTextFont[] = [
  {
    id: 'be-vietnam-pro',
    label: 'Be Vietnam Pro',
    family: 'Be Vietnam Pro',
    regular: 'BeVietnamPro-Regular.ttf',
    bold: 'BeVietnamPro-Bold.ttf',
  },
  {
    id: 'roboto',
    label: 'Roboto',
    family: 'Roboto',
    regular: 'Roboto-Regular.ttf',
    bold: 'Roboto-Bold.ttf',
  },
  {
    id: 'montserrat',
    label: 'Montserrat',
    family: 'Montserrat',
    regular: 'Montserrat-Regular.ttf',
    bold: 'Montserrat-Bold.ttf',
  },
  { id: 'lora', label: 'Lora', family: 'Lora', regular: 'Lora-Regular.ttf', bold: 'Lora-Bold.ttf' },
  {
    id: 'playfair-display',
    label: 'Playfair Display',
    family: 'Playfair Display',
    regular: 'PlayfairDisplay-Regular.ttf',
    bold: 'PlayfairDisplay-Bold.ttf',
  },
  {
    id: 'dancing-script',
    label: 'Dancing Script',
    family: 'Dancing Script',
    regular: 'DancingScript-Regular.ttf',
    bold: 'DancingScript-Bold.ttf',
  },
  { id: 'bungee', label: 'Bungee', family: 'Bungee', regular: 'Bungee-Regular.ttf' },
  { id: 'pacifico', label: 'Pacifico', family: 'Pacifico', regular: 'Pacifico-Regular.ttf' },
];

export const defaultTextLineHeight = 1.2;
export const textLineHeights = [1, 1.2, 1.5, 2] as const;

// Kích thước phụ của chữ tính theo em (bội số cỡ chữ), dùng chung cho phần xem trước và MP4.
export const textLayout = {
  // Chữ xuống dòng khi chạm 90% bề rộng khung.
  maxWidthRatio: 0.9,
  boxPaddingX: 0.3,
  boxPaddingY: 0.12,
  boxRadius: 0.15,
  shadowOffset: 0.06,
  // Độ mờ của bóng đổ màu đen.
  shadowOpacity: 0.6,
} as const;

export function findProjectTextFont(id: string | undefined): ProjectTextFont | undefined {
  return id ? projectTextFonts.find((font) => font.id === id) : undefined;
}

// Kiểu chữ hoa áp lúc hiển thị và lúc xuất, nội dung gốc người dùng gõ vẫn giữ nguyên.
export function applyProjectTextCase(
  content: string,
  textCase: ProjectTextCase | undefined,
): string {
  switch (textCase) {
    case 'upper':
      return content.toLocaleUpperCase('vi');
    case 'lower':
      return content.toLocaleLowerCase('vi');
    case 'title':
      return content.replace(
        /(^|\s)(\S)/gu,
        (_, space: string, letter: string) => space + letter.toLocaleUpperCase('vi'),
      );
    default:
      return content;
  }
}

export type ProjectTransitionType =
  'dissolve' | 'fade-black' | 'fade-white' | 'slide' | 'wipe' | 'zoom';

export const projectTransitionTypes: readonly ProjectTransitionType[] = [
  'dissolve',
  'fade-black',
  'fade-white',
  'slide',
  'wipe',
  'zoom',
];

/*
 * Chuyển cảnh giữa clip này và clip liền sau trên track chính (giống CapCut lưu ở clip bên trái).
 * Hiệu ứng căn giữa điểm nối: clip trước chạy tiếp duration/2 sau điểm nối, clip sau bắt đầu sớm
 * duration/2; vị trí clip và độ dài timeline không đổi.
 */
export interface ProjectClipTransition {
  type: ProjectTransitionType;
  // Giây trên timeline.
  duration: number;
}

export const defaultTransitionDuration = 0.5;
export const minimumTransitionDuration = 0.1;

// Dài nhất bằng nửa clip ngắn hơn trong hai clip nối nhau, để hai chuyển cảnh của một clip không chồng nhau.
export function getMaximumTransitionDuration(
  leftClipDuration: number,
  rightClipDuration: number,
): number {
  return Math.min(leftClipDuration, rightClipDuration) / 2;
}

// null khi hai clip quá ngắn để có chuyển cảnh dài tối thiểu.
export function clampTransitionDuration(
  duration: number,
  leftClipDuration: number,
  rightClipDuration: number,
): number | null {
  const maximum = getMaximumTransitionDuration(leftClipDuration, rightClipDuration);

  return maximum < minimumTransitionDuration
    ? null
    : Math.min(maximum, Math.max(minimumTransitionDuration, duration));
}

// Timeline lưu trong dự án tham chiếu media bằng assetId, không lưu URL ký tạm; clip chữ không có assetId.
export interface ProjectTimelineClip {
  id: string;
  kind: ProjectClipKind;
  assetId?: string;
  start: number;
  trimStart: number;
  trimEnd: number;
  // Tốc độ 0,1..10 cho clip video/nhạc (thiếu là 1). trimStart/trimEnd tính theo nguồn,
  // độ dài trên timeline = (trimEnd - trimStart) / speed.
  speed?: number;
  transform?: ProjectClipTransform;
  text?: ProjectTextStyle;
  // Âm lượng 0..1 (thiếu là 1) và độ dài fade (giây trên timeline, thiếu là 0) cho clip có tiếng.
  volume?: number;
  fadeIn?: number;
  fadeOut?: number;
  // Chỉ có ở clip video/ảnh trên track chính và không phải clip cuối của track đó.
  transition?: ProjectClipTransition;
}

export interface ProjectTimelineTrack {
  id: string;
  kind?: ProjectTrackKind;
  muted: boolean;
  clips: ProjectTimelineClip[];
}

export interface ProjectCanvas {
  width: number;
  height: number;
}

export interface ProjectTimeline {
  // Thiếu ở dự án lưu trước khi có tỉ lệ khung: mặc định 1920x1080.
  canvas?: ProjectCanvas;
  // Màu nền khung hình '#RRGGBB' ở chỗ không có hình phủ; thiếu là đen.
  background?: string;
  tracks: ProjectTimelineTrack[];
}

export interface ProjectSummary {
  id: string;
  name: string;
  version: number;
  updatedAt: string;
}

export interface ProjectResponse extends ProjectSummary {
  timeline: ProjectTimeline;
  createdAt: string;
}

export interface ListProjectsResponse {
  projects: ProjectSummary[];
}

export interface CreateProjectRequest {
  name?: string;
}

// version là phiên bản client đang sửa; máy chủ từ chối (409) nếu đã có bản mới hơn.
export interface SaveProjectRequest {
  version: number;
  name: string;
  timeline: ProjectTimeline;
}
