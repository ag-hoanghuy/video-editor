/**
 * Chuỗi hằng số cứng trong các DLL của CapCut (videoeditor.dll, VECreator.dll...).
 * CapCut chỉ tự tìm media khi path bắt đầu bằng đúng token này; token khác
 * (ID draft, UUID ngẫu nhiên) cho kết quả "Media lost".
 */
export const DRAFT_PATH_TOKEN = '##_draftpath_placeholder_0E685133-18CE-45ED-8CB8-2904A212EC80_##';

/** Thư mục media bên trong project; meta dùng './media/<file>', content dùng token + '/media/<file>'. */
export const MEDIA_DIR = 'media';

export const COVER_FILE = 'draft_cover.jpg';

/** CapCut ghi ảnh có thời lượng 3 giờ (micro-giây). */
export const PHOTO_DURATION_US = 10_800_000_000;

export const PLATFORM = {
  app_id: 359289,
  app_source: 'cc',
  app_version: '6.7.0',
  os: 'windows',
} as const;

export const DRAFT_NEW_VERSION = '140.0.0';
export const DRAFT_VERSION = 360000;

export const TEXT_DEFAULTS = { size: 10, color: '#FFFFFF', bold: true } as const;

export const TEXT_RENDER_INDEX_BASE = 15000;

export const NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** Các khóa phải ghi là số thực (1.0 chứ không phải 1) để giống file đã kiểm. */
export const FLOAT_KEYS: ReadonlySet<string> = new Set([
  'fps',
  'speed',
  'line_spacing',
  'line_max_width',
  'global_alpha',
  'upper_left_x',
  'upper_left_y',
  'upper_right_x',
  'upper_right_y',
  'lower_left_x',
  'lower_left_y',
  'lower_right_x',
  'lower_right_y',
  'crop_scale',
  'volume',
  'alpha',
  'rotation',
  'x',
  'y',
  'value',
  'last_nonzero_volume',
  'intensity',
  'size',
  'color',
]);
