import { IsUUID } from 'class-validator';

export class ProjectIdParamDto {
  @IsUUID('4', { message: 'projectId phải là UUID v4 hợp lệ.' })
  projectId!: string;
}

export class ProjectAssetParamDto extends ProjectIdParamDto {
  @IsUUID('4', { message: 'assetId phải là UUID v4 hợp lệ.' })
  assetId!: string;
}
