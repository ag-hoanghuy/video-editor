import type { AddProjectAssetsRequest } from '@ag-go-video-editor/shared';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';

export class AddProjectAssetsDto implements AddProjectAssetsRequest {
  @IsArray({ message: 'assetIds phải là mảng.' })
  @ArrayMinSize(1, { message: 'Chọn ít nhất một tệp.' })
  @ArrayMaxSize(200, { message: 'Chọn tối đa 200 tệp mỗi lần.' })
  @IsUUID('4', { each: true, message: 'assetIds phải là UUID v4 hợp lệ.' })
  assetIds!: string[];
}
