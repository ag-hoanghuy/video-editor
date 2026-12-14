import { IsOptional, IsUUID } from 'class-validator';

export class ListAssetsQueryDto {
  @IsOptional()
  @IsUUID('4', { message: 'projectId phải là UUID v4 hợp lệ.' })
  projectId?: string;
}
