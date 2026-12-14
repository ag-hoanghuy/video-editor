import type { AssetContentType, CreateAssetUploadSessionRequest } from '@ag-go-video-editor/shared';
import { IsIn, IsInt, IsString, IsUUID, Matches, MaxLength, Min, MinLength } from 'class-validator';
import { assetContentTypes } from '../asset-content-type';

export class CreateAssetUploadSessionDto implements CreateAssetUploadSessionRequest {
  @IsString({ message: 'filename phải là chuỗi.' })
  @MaxLength(255, { message: 'filename không được vượt quá 255 ký tự.' })
  @Matches(/^[^/\\]+\.[a-z0-9]+$/i, { message: 'filename phải là tên tệp hợp lệ có đuôi.' })
  filename!: string;

  @IsIn(assetContentTypes, {
    message: 'Chỉ hỗ trợ video MP4/MOV, ảnh JPG/PNG/WebP và âm thanh MP3/WAV/M4A/AAC.',
  })
  contentType!: AssetContentType;

  @IsInt({ message: 'sizeBytes phải là số nguyên.' })
  @Min(1, { message: 'Tệp rỗng không thể tải lên.' })
  sizeBytes!: number;

  @IsString({ message: 'fingerprint phải là chuỗi.' })
  @MinLength(1, { message: 'fingerprint không được để trống.' })
  @MaxLength(512, { message: 'fingerprint không được vượt quá 512 ký tự.' })
  fingerprint!: string;

  @IsUUID('4', { message: 'projectId phải là UUID v4 hợp lệ.' })
  projectId!: string;
}
