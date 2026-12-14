import type { ProjectExportPackageResponse } from '@ag-go-video-editor/shared';
import { Controller, Get, HttpCode, Param, Res, StreamableFile } from '@nestjs/common';
import type { ServerResponse } from 'node:http';
import { abortWhenResponseClosesEarly } from '../project-export/project-export-sources.service';
import { ProjectIdParamDto } from '../projects/dto/project-id-param.dto';
import { PremiereExportService } from './premiere-export.service';

@Controller('api/projects/:projectId/export/premiere')
export class PremiereExportController {
  constructor(private readonly premiereExportService: PremiereExportService) {}

  @Get('check')
  @HttpCode(204)
  checkExport(@Param() params: ProjectIdParamDto): Promise<void> {
    return this.premiereExportService.checkExport(params.projectId);
  }

  // Trình duyệt tự ghép ZIP: chỉ nhận tệp nhỏ và URL ký để tải media thẳng từ R2.
  @Get('package')
  createPackage(@Param() params: ProjectIdParamDto): Promise<ProjectExportPackageResponse> {
    return this.premiereExportService.createPackage(params.projectId);
  }

  @Get()
  async exportProject(
    @Param() params: ProjectIdParamDto,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<StreamableFile> {
    const file = await this.premiereExportService.createExport(
      params.projectId,
      abortWhenResponseClosesEarly(response),
    );

    return new StreamableFile(file.stream, {
      type: 'application/zip',
      disposition: `attachment; filename="${file.fileName}"`,
    });
  }
}
