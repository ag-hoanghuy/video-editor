import type { ProjectExportPackageResponse } from '@ag-go-video-editor/shared';
import { Controller, Get, HttpCode, Param, Res, StreamableFile } from '@nestjs/common';
import type { ServerResponse } from 'node:http';
import { abortWhenResponseClosesEarly } from '../project-export/project-export-sources.service';
import { ProjectIdParamDto } from '../projects/dto/project-id-param.dto';
import { CapcutExportService } from './capcut-export.service';

@Controller('api/projects/:projectId/export/capcut')
export class CapcutExportController {
  constructor(private readonly capcutExportService: CapcutExportService) {}

  @Get('check')
  @HttpCode(204)
  checkExport(@Param() params: ProjectIdParamDto): Promise<void> {
    return this.capcutExportService.checkExport(params.projectId);
  }

  // Trình duyệt tự ghép ZIP: chỉ nhận tệp nhỏ và URL ký để tải media thẳng từ R2.
  @Get('package')
  createPackage(@Param() params: ProjectIdParamDto): Promise<ProjectExportPackageResponse> {
    return this.capcutExportService.createPackage(params.projectId);
  }

  @Get()
  async exportProject(
    @Param() params: ProjectIdParamDto,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<StreamableFile> {
    const file = await this.capcutExportService.createExport(
      params.projectId,
      abortWhenResponseClosesEarly(response),
    );

    return new StreamableFile(file.stream, {
      type: 'application/zip',
      disposition: `attachment; filename="${file.fileName}"`,
    });
  }
}
