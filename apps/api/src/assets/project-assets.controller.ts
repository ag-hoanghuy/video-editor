import type { RemoveProjectAssetResponse } from '@ag-go-video-editor/shared';
import { Body, Controller, Delete, HttpCode, Param, Post } from '@nestjs/common';
import { ProjectsService } from '../projects/projects.service';
import { AssetsService } from './assets.service';
import { AddProjectAssetsDto } from './dto/add-project-assets.dto';
import { ProjectAssetParamDto, ProjectIdParamDto } from './dto/project-asset-param.dto';

// Thư viện riêng của từng dự án: thêm tệp đã có, gỡ tệp khỏi dự án.
@Controller('api/projects/:projectId/assets')
export class ProjectAssetsController {
  constructor(
    private readonly assetsService: AssetsService,
    private readonly projectsService: ProjectsService,
  ) {}

  @Post()
  @HttpCode(204)
  addAssets(
    @Param() params: ProjectIdParamDto,
    @Body() request: AddProjectAssetsDto,
  ): Promise<void> {
    return this.projectsService.addAssetsToProject(params.projectId, request.assetIds);
  }

  @Delete(':assetId')
  removeAsset(@Param() params: ProjectAssetParamDto): Promise<RemoveProjectAssetResponse> {
    return this.assetsService.removeFromProject(params.projectId, params.assetId);
  }
}
