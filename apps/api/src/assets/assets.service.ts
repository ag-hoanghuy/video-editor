import type {
  CreateAssetUploadUrlResponse,
  GetAssetPlaybackUrlResponse,
  ListAssetsResponse,
  RemoveProjectAssetResponse,
  VideoContentType,
} from '@ag-go-video-editor/shared';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { In, type Repository } from 'typeorm';
import { ProjectsService } from '../projects/projects.service';
import { StorageService } from '../storage/storage.service';
import { createOriginalAssetObjectKey } from './asset-object-key';
import { createAssetResponse } from './asset-response';
import { AssetUploadSessionEntity } from './entities/asset-upload-session.entity';
import { AssetEntity } from './entities/asset.entity';

@Injectable()
export class AssetsService {
  constructor(
    @InjectRepository(AssetEntity) private readonly assets: Repository<AssetEntity>,
    @InjectRepository(AssetUploadSessionEntity)
    private readonly sessions: Repository<AssetUploadSessionEntity>,
    private readonly storageService: StorageService,
    private readonly projectsService: ProjectsService,
  ) {}

  async createUploadUrl(contentType: VideoContentType): Promise<CreateAssetUploadUrlResponse> {
    const assetId = randomUUID();
    const objectKey = createOriginalAssetObjectKey(assetId);
    const presignedUrl = await this.storageService.createPresignedPutUrl({
      contentType,
      objectKey,
    });

    return {
      assetId,
      objectKey,
      uploadUrl: presignedUrl.url,
      expiresIn: presignedUrl.expiresIn,
    };
  }

  async getPlaybackUrl(assetId: string): Promise<GetAssetPlaybackUrlResponse> {
    const objectKey = createOriginalAssetObjectKey(assetId);
    const playbackKey = await this.storageService.resolveObjectKey(objectKey);
    const presignedUrl = await this.storageService.createPresignedGetUrl(playbackKey);

    return {
      assetId,
      playbackUrl: presignedUrl.url,
      expiresIn: presignedUrl.expiresIn,
    };
  }

  // Có projectId: thư viện của dự án đó; không có: mọi tệp (để lấy tệp từ dự án khác).
  async listAssets(projectId?: string): Promise<ListAssetsResponse> {
    const assets = await this.assets.find({
      ...(projectId
        ? { where: { id: In(await this.projectsService.listProjectAssetIds(projectId)) } }
        : {}),
      order: { createdAt: 'ASC' },
    });
    const projectIds = await this.projectsService.findAssetProjectIds(
      assets.map((asset) => asset.id),
    );

    return {
      assets: await Promise.all(
        assets.map((asset) =>
          createAssetResponse(asset, this.storageService, projectIds.get(asset.id) ?? []),
        ),
      ),
    };
  }

  // Gỡ khỏi thư viện dự án; không còn dự án nào giữ thì xóa hẳn tệp khỏi kho lưu trữ.
  async removeFromProject(projectId: string, assetId: string): Promise<RemoveProjectAssetResponse> {
    await this.findAsset(assetId);
    const remainingProjects = await this.projectsService.removeAssetFromProject(projectId, assetId);

    if (remainingProjects > 0) {
      return { deleted: false };
    }

    await this.deleteAsset(assetId);
    return { deleted: true };
  }

  async deleteAsset(assetId: string): Promise<void> {
    const asset = await this.findAsset(assetId);
    const usedByProjects = await this.projectsService.findProjectNamesUsingAsset(asset.id);

    if (usedByProjects.length > 0) {
      throw new ConflictException(
        `Tệp đang được dùng trong dự án: ${usedByProjects.map((name) => `"${name}"`).join(', ')}.`,
      );
    }

    const uploadingSessions = await this.sessions.findBy({ assetId, status: 'uploading' });

    for (const session of uploadingSessions) {
      if (session.multipartUploadId) {
        await this.storageService.abortMultipartUpload(asset.storageKey, session.multipartUploadId);
      }
    }

    await this.storageService.deleteObject(asset.storageKey);

    for (const derivativeKey of [asset.thumbnailKey, asset.proxyKey]) {
      if (derivativeKey) {
        await this.storageService.deleteObject(derivativeKey);
      }
    }

    await this.assets.delete({ id: asset.id });
  }

  private async findAsset(assetId: string): Promise<AssetEntity> {
    const asset = await this.assets.findOneBy({ id: assetId });

    if (!asset) {
      throw new NotFoundException('Không tìm thấy tệp phương tiện.');
    }

    return asset;
  }
}
