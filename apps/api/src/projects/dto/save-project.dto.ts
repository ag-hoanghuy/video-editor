import {
  minimumTransitionDuration,
  projectTextFonts,
  projectTransitionTypes,
  type ProjectCanvas,
  type ProjectClipKind,
  type ProjectClipTransform,
  type ProjectClipTransition,
  type ProjectTransitionType,
  type ProjectTextAlign,
  type ProjectTextCase,
  type ProjectTextStyle,
  type ProjectTimeline,
  type ProjectTimelineClip,
  type ProjectTimelineTrack,
  type ProjectTrackKind,
  type SaveProjectRequest,
} from '@ag-go-video-editor/shared';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const projectClipKinds: ProjectClipKind[] = ['video', 'image', 'text', 'audio'];
const projectTrackKinds: ProjectTrackKind[] = ['audio'];
// Fade dài nhất cho phép, khớp giới hạn trên bảng thuộc tính.
const maximumFadeSeconds = 10;
const minimumClipSpeed = 0.1;
const maximumClipSpeed = 10;
const finiteNumber = { allowInfinity: false, allowNaN: false };
const textFontIds = projectTextFonts.map((font) => font.id);
const textAligns: ProjectTextAlign[] = ['left', 'center', 'right'];
const textCases: ProjectTextCase[] = ['none', 'upper', 'lower', 'title'];

export class ProjectClipTransformDto implements ProjectClipTransform {
  @IsNumber(finiteNumber, { message: 'scale phải là số.' })
  @Min(0.01, { message: 'scale quá nhỏ.' })
  @Max(20, { message: 'scale quá lớn.' })
  scale!: number;

  @IsNumber(finiteNumber, { message: 'x phải là số.' })
  @Min(-10, { message: 'x nằm ngoài phạm vi cho phép.' })
  @Max(10, { message: 'x nằm ngoài phạm vi cho phép.' })
  x!: number;

  @IsNumber(finiteNumber, { message: 'y phải là số.' })
  @Min(-10, { message: 'y nằm ngoài phạm vi cho phép.' })
  @Max(10, { message: 'y nằm ngoài phạm vi cho phép.' })
  y!: number;

  @IsOptional()
  @IsNumber(finiteNumber, { message: 'Góc xoay phải là số.' })
  @Min(-360, { message: 'Góc xoay tối thiểu là -360°.' })
  @Max(360, { message: 'Góc xoay tối đa là 360°.' })
  rotation?: number;

  @IsOptional()
  @IsBoolean({ message: 'flipX phải là true hoặc false.' })
  flipX?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'flipY phải là true hoặc false.' })
  flipY?: boolean;

  @IsOptional()
  @IsNumber(finiteNumber, { message: 'Độ trong suốt phải là số.' })
  @Min(0, { message: 'Độ trong suốt không được âm.' })
  @Max(1, { message: 'Độ trong suốt tối đa là 100%.' })
  opacity?: number;
}

export class ProjectTextStyleDto implements ProjectTextStyle {
  @IsString({ message: 'Nội dung chữ phải là chuỗi.' })
  @MaxLength(500, { message: 'Nội dung chữ không được vượt quá 500 ký tự.' })
  content!: string;

  @IsNumber(finiteNumber, { message: 'Cỡ chữ phải là số.' })
  @Min(1, { message: 'Cỡ chữ tối thiểu là 1.' })
  @Max(200, { message: 'Cỡ chữ tối đa là 200.' })
  size!: number;

  @Matches(/^#[0-9a-f]{6}$/i, { message: 'Màu chữ phải có dạng #RRGGBB.' })
  color!: string;

  @IsBoolean({ message: 'bold phải là true hoặc false.' })
  bold!: boolean;

  @IsOptional()
  @IsIn(textFontIds, { message: 'Font chữ không có trong danh sách.' })
  font?: string;

  @IsOptional()
  @IsBoolean({ message: 'italic phải là true hoặc false.' })
  italic?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'underline phải là true hoặc false.' })
  underline?: boolean;

  @IsOptional()
  @IsIn(textAligns, { message: 'Căn lề phải là left, center hoặc right.' })
  align?: ProjectTextAlign;

  @IsOptional()
  @IsIn(textCases, { message: 'Kiểu chữ hoa phải là none, upper, lower hoặc title.' })
  textCase?: ProjectTextCase;

  @IsOptional()
  @IsNumber(finiteNumber, { message: 'Giãn dòng phải là số.' })
  @Min(0.5, { message: 'Giãn dòng tối thiểu là 0,5.' })
  @Max(3, { message: 'Giãn dòng tối đa là 3.' })
  lineHeight?: number;

  @IsOptional()
  @Matches(/^#[0-9a-f]{6}$/i, { message: 'Màu viền phải có dạng #RRGGBB.' })
  strokeColor?: string;

  @IsOptional()
  @IsNumber(finiteNumber, { message: 'Độ dày viền phải là số.' })
  @Min(0, { message: 'Độ dày viền không được âm.' })
  @Max(0.5, { message: 'Viền quá dày.' })
  strokeWidth?: number;

  @IsOptional()
  @Matches(/^#[0-9a-f]{6}$/i, { message: 'Màu nền chữ phải có dạng #RRGGBB.' })
  backgroundColor?: string;

  @IsOptional()
  @IsBoolean({ message: 'shadow phải là true hoặc false.' })
  shadow?: boolean;
}

export class ProjectCanvasDto implements ProjectCanvas {
  @IsInt({ message: 'Chiều rộng khung phải là số nguyên.' })
  @Min(16, { message: 'Chiều rộng khung quá nhỏ.' })
  @Max(7680, { message: 'Chiều rộng khung quá lớn.' })
  width!: number;

  @IsInt({ message: 'Chiều cao khung phải là số nguyên.' })
  @Min(16, { message: 'Chiều cao khung quá nhỏ.' })
  @Max(7680, { message: 'Chiều cao khung quá lớn.' })
  height!: number;
}

// Giới hạn chống payload quá lớn; dư sức cho dự án dựng video thông thường.
const maximumTracks = 50;
const maximumClipsPerTrack = 1000;
const maximumTimelineSeconds = 24 * 60 * 60;

// Độ dài tối đa phụ thuộc hai clip nên chỉ chặn giá trị vô lý; lúc xuất tự kẹp theo clip.
export class ProjectClipTransitionDto implements ProjectClipTransition {
  @IsIn([...projectTransitionTypes], { message: 'Loại chuyển cảnh không có trong danh sách.' })
  type!: ProjectTransitionType;

  @IsNumber(finiteNumber, { message: 'Thời lượng chuyển cảnh phải là số.' })
  @Min(minimumTransitionDuration, { message: 'Chuyển cảnh ngắn nhất 0,1 giây.' })
  @Max(maximumTimelineSeconds, { message: 'Chuyển cảnh quá dài.' })
  duration!: number;
}

export class ProjectTimelineClipDto implements ProjectTimelineClip {
  @IsString({ message: 'id của clip phải là chuỗi.' })
  @MinLength(1, { message: 'id của clip không được để trống.' })
  @MaxLength(64, { message: 'id của clip không được vượt quá 64 ký tự.' })
  id!: string;

  @IsIn(projectClipKinds, { message: 'kind của clip phải là video, image, text hoặc audio.' })
  kind!: ProjectClipKind;

  // Clip chữ không gắn tệp trong thư viện.
  @ValidateIf((clip: ProjectTimelineClipDto) => clip.kind !== 'text')
  @IsUUID('4', { message: 'assetId của clip phải là UUID v4 hợp lệ.' })
  assetId?: string;

  @IsNumber({ allowInfinity: false, allowNaN: false }, { message: 'start phải là số.' })
  @Min(0, { message: 'start không được âm.' })
  @Max(maximumTimelineSeconds, { message: 'start vượt quá thời lượng cho phép.' })
  start!: number;

  @IsNumber({ allowInfinity: false, allowNaN: false }, { message: 'trimStart phải là số.' })
  @Min(0, { message: 'trimStart không được âm.' })
  trimStart!: number;

  @IsNumber({ allowInfinity: false, allowNaN: false }, { message: 'trimEnd phải là số.' })
  @Max(maximumTimelineSeconds, { message: 'trimEnd vượt quá thời lượng cho phép.' })
  trimEnd!: number;

  @IsOptional()
  @IsNumber(finiteNumber, { message: 'speed phải là số.' })
  @Min(minimumClipSpeed, { message: 'Tốc độ tối thiểu là 0,1×.' })
  @Max(maximumClipSpeed, { message: 'Tốc độ tối đa là 10×.' })
  speed?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => ProjectClipTransformDto)
  transform?: ProjectClipTransformDto;

  @ValidateIf((clip: ProjectTimelineClipDto) => clip.kind === 'text' || clip.text !== undefined)
  @ValidateNested()
  @Type(() => ProjectTextStyleDto)
  text?: ProjectTextStyleDto;

  @IsOptional()
  @IsNumber(finiteNumber, { message: 'volume phải là số.' })
  @Min(0, { message: 'Âm lượng không được âm.' })
  @Max(1, { message: 'Âm lượng tối đa là 100%.' })
  volume?: number;

  @IsOptional()
  @IsNumber(finiteNumber, { message: 'fadeIn phải là số.' })
  @Min(0, { message: 'Fade in không được âm.' })
  @Max(maximumFadeSeconds, { message: `Fade in tối đa ${maximumFadeSeconds} giây.` })
  fadeIn?: number;

  @IsOptional()
  @IsNumber(finiteNumber, { message: 'fadeOut phải là số.' })
  @Min(0, { message: 'Fade out không được âm.' })
  @Max(maximumFadeSeconds, { message: `Fade out tối đa ${maximumFadeSeconds} giây.` })
  fadeOut?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => ProjectClipTransitionDto)
  transition?: ProjectClipTransitionDto;
}

export class ProjectTimelineTrackDto implements ProjectTimelineTrack {
  @IsString({ message: 'id của track phải là chuỗi.' })
  @MinLength(1, { message: 'id của track không được để trống.' })
  @MaxLength(64, { message: 'id của track không được vượt quá 64 ký tự.' })
  id!: string;

  @IsOptional()
  @IsIn(projectTrackKinds, { message: 'kind của track chỉ có thể là audio.' })
  kind?: ProjectTrackKind;

  @IsBoolean({ message: 'muted phải là true hoặc false.' })
  muted!: boolean;

  @IsArray({ message: 'clips phải là mảng.' })
  @ArrayMaxSize(maximumClipsPerTrack, { message: 'Một track có quá nhiều clip.' })
  @ValidateNested({ each: true })
  @Type(() => ProjectTimelineClipDto)
  clips!: ProjectTimelineClipDto[];
}

export class ProjectTimelineDto implements ProjectTimeline {
  @IsOptional()
  @ValidateNested()
  @Type(() => ProjectCanvasDto)
  canvas?: ProjectCanvasDto;

  @IsOptional()
  @Matches(/^#[0-9a-f]{6}$/i, { message: 'Màu nền phải có dạng #RRGGBB.' })
  background?: string;

  @IsArray({ message: 'tracks phải là mảng.' })
  @ArrayMinSize(1, { message: 'Dự án phải có track chính.' })
  @ArrayMaxSize(maximumTracks, { message: 'Dự án có quá nhiều track.' })
  @ValidateNested({ each: true })
  @Type(() => ProjectTimelineTrackDto)
  tracks!: ProjectTimelineTrackDto[];
}

export class SaveProjectDto implements SaveProjectRequest {
  @IsInt({ message: 'version phải là số nguyên.' })
  @Min(1, { message: 'version không hợp lệ.' })
  version!: number;

  @IsString({ message: 'name phải là chuỗi.' })
  @MinLength(1, { message: 'Tên dự án không được để trống.' })
  @MaxLength(120, { message: 'Tên dự án không được vượt quá 120 ký tự.' })
  name!: string;

  @ValidateNested()
  @Type(() => ProjectTimelineDto)
  timeline!: ProjectTimelineDto;
}
