import type {
  AssetResponse,
  AssetUploadPartUrlsResponse,
  AssetUploadSessionResponse,
  CreateAssetUploadUrlResponse,
  GetAssetPlaybackUrlResponse,
  ListAssetsResponse,
} from '@ag-go-video-editor/shared';
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { AssetUploadsService } from './asset-uploads.service';
import { AssetsService } from './assets.service';
import { AssetIdParamDto } from './dto/asset-id-param.dto';
import { CreateAssetUploadPartUrlsDto } from './dto/create-asset-upload-part-urls.dto';
import { CreateAssetUploadSessionDto } from './dto/create-asset-upload-session.dto';
import { CreateAssetUploadUrlDto } from './dto/create-asset-upload-url.dto';
import { ListAssetsQueryDto } from './dto/list-assets-query.dto';

@Controller('api/assets')
export class AssetsController {
  constructor(
    private readonly assetsService: AssetsService,
    private readonly assetUploadsService: AssetUploadsService,
  ) {}

  @Get()
  listAssets(@Query() query: ListAssetsQueryDto): Promise<ListAssetsResponse> {
    return this.assetsService.listAssets(query.projectId);
  }

  @Post('upload-url')
  createUploadUrl(@Body() request: CreateAssetUploadUrlDto): Promise<CreateAssetUploadUrlResponse> {
    return this.assetsService.createUploadUrl(request.contentType);
  }

  @Post('upload-session')
  createUploadSession(
    @Body() request: CreateAssetUploadSessionDto,
  ): Promise<AssetUploadSessionResponse> {
    return this.assetUploadsService.createSession(request);
  }

  @Post(':assetId/upload-parts')
  createUploadPartUrls(
    @Param() params: AssetIdParamDto,
    @Body() request: CreateAssetUploadPartUrlsDto,
  ): Promise<AssetUploadPartUrlsResponse> {
    return this.assetUploadsService.createPartUrls(params.assetId, request.partNumbers);
  }

  @Post(':assetId/complete')
  @HttpCode(200)
  completeUpload(@Param() params: AssetIdParamDto): Promise<AssetResponse> {
    return this.assetUploadsService.complete(params.assetId);
  }

  @Get(':assetId/playback-url')
  getPlaybackUrl(@Param() params: AssetIdParamDto): Promise<GetAssetPlaybackUrlResponse> {
    return this.assetsService.getPlaybackUrl(params.assetId);
  }

  @Delete(':assetId')
  @HttpCode(204)
  deleteAsset(@Param() params: AssetIdParamDto): Promise<void> {
    return this.assetsService.deleteAsset(params.assetId);
  }
}
