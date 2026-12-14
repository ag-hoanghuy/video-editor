import type {
  AssetResponse,
  AssetUploadPartUrlsResponse,
  AssetUploadSessionResponse,
  CreateAssetUploadSessionRequest,
} from '@ag-go-video-editor/shared';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { MoreThan, type Repository } from 'typeorm';
import { FfmpegService, type MediaProbeResult } from '../ffmpeg/ffmpeg.service';
import { ProjectsService } from '../projects/projects.service';
import { StorageService } from '../storage/storage.service';
import {
  getAssetKind,
  getAssetObjectExtension,
  isFilenameMatchingContentType,
} from './asset-content-type';
import { createOriginalAssetObjectKey } from './asset-object-key';
import { createAssetResponse } from './asset-response';
import { AssetPreviewProxiesService } from './asset-preview-proxies.service';
import { AssetThumbnailsService } from './asset-thumbnails.service';
import { ASSET_UPLOAD_CONFIG, type AssetUploadConfig } from './asset-upload.config';
import { AssetUploadSessionEntity } from './entities/asset-upload-session.entity';
import { AssetEntity } from './entities/asset.entity';
import {
  getCompletedPartNumbers,
  getMultipartLayout,
  hasAllExpectedParts,
  multipartResumeWindowMs,
  multipartThresholdBytes,
} from './upload-multipart';

const invalidMediaMessage =
  'Không đọc được nội dung tệp. Tệp có thể bị lỗi hoặc không đúng định dạng đã khai báo.';

function formatGibibytes(bytes: number): string {
  return `${(bytes / 1024 ** 3).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} GB`;
}

@Injectable()
export class AssetUploadsService {
  private readonly logger = new Logger(AssetUploadsService.name);

  constructor(
    @InjectRepository(AssetEntity) private readonly assets: Repository<AssetEntity>,
    @InjectRepository(AssetUploadSessionEntity)
    private readonly sessions: Repository<AssetUploadSessionEntity>,
    private readonly projectsService: ProjectsService,
    private readonly storageService: StorageService,
    private readonly ffmpegService: FfmpegService,
    private readonly assetThumbnails: AssetThumbnailsService,
    private readonly previewProxies: AssetPreviewProxiesService,
    @Inject(ASSET_UPLOAD_CONFIG) private readonly config: AssetUploadConfig,
  ) {}

  async createSession(
    request: CreateAssetUploadSessionRequest,
  ): Promise<AssetUploadSessionResponse> {
    this.validateUploadRequest(request);
    await this.projectsService.assertProjectExists(request.projectId);

    const resumable = await this.findResumableSession(request);

    // Tệp thuộc dự án ngay từ lúc bắt đầu tải để mục "Tải lên dở" hiện đúng thư viện của dự án.
    if (resumable) {
      await this.projectsService.addAssetsToProject(request.projectId, [resumable.asset.id]);
      return this.describeSession(resumable.session, resumable.asset);
    }

    const assetId = randomUUID();
    const storageKey = createOriginalAssetObjectKey(
      assetId,
      getAssetObjectExtension(request.contentType),
    );
    const isMultipart = request.sizeBytes > multipartThresholdBytes;
    const multipartUploadId = isMultipart
      ? await this.storageService.createMultipartUpload(storageKey, request.contentType)
      : null;

    const asset = await this.assets.save(
      this.assets.create({
        id: assetId,
        kind: getAssetKind(request.contentType),
        filename: request.filename,
        contentType: request.contentType,
        sizeBytes: String(request.sizeBytes),
        storageKey,
        status: 'uploading',
        durationSeconds: null,
        width: null,
        height: null,
        videoCodec: null,
        thumbnailKey: null,
        proxyKey: null,
        proxyStatus: null,
      }),
    );
    const session = await this.sessions.save(
      this.sessions.create({
        id: randomUUID(),
        assetId,
        mode: isMultipart ? 'multipart' : 'single',
        multipartUploadId,
        fingerprint: request.fingerprint,
        status: 'uploading',
        expiresAt: new Date(Date.now() + multipartResumeWindowMs),
      }),
    );
    await this.projectsService.addAssetsToProject(request.projectId, [assetId]);

    return this.describeSession(session, asset);
  }

  async createPartUrls(
    assetId: string,
    partNumbers: number[],
  ): Promise<AssetUploadPartUrlsResponse> {
    const { asset, session } = await this.getUploadingSession(assetId);

    if (session.mode !== 'multipart' || !session.multipartUploadId) {
      throw new BadRequestException('Phiên tải lên này không chia nhiều phần.');
    }

    const { partCount } = getMultipartLayout(Number(asset.sizeBytes));

    if (partNumbers.some((partNumber) => partNumber > partCount)) {
      throw new BadRequestException(`Số thứ tự phần phải từ 1 đến ${partCount}.`);
    }

    const uploadId = session.multipartUploadId;
    const signedParts = await Promise.all(
      [...new Set(partNumbers)].map(async (partNumber) => {
        const signed = await this.storageService.createPresignedUploadPartUrl(
          asset.storageKey,
          uploadId,
          partNumber,
        );

        return { partNumber, uploadUrl: signed.url, expiresIn: signed.expiresIn };
      }),
    );

    return {
      parts: signedParts.map(({ partNumber, uploadUrl }) => ({ partNumber, uploadUrl })),
      expiresIn: signedParts[0]?.expiresIn ?? 0,
    };
  }

  async complete(assetId: string): Promise<AssetResponse> {
    const existingAsset = await this.assets.findOneBy({ id: assetId });

    if (existingAsset?.status === 'ready') {
      return this.toResponse(existingAsset);
    }

    const { asset, session } = await this.getUploadingSession(assetId);
    const sizeBytes = Number(asset.sizeBytes);

    if (session.mode === 'multipart' && session.multipartUploadId) {
      const parts = await this.storageService.listParts(
        asset.storageKey,
        session.multipartUploadId,
      );

      if (!hasAllExpectedParts(parts, sizeBytes)) {
        throw new BadRequestException('Chưa tải lên đủ các phần của tệp. Hãy thử tải tiếp.');
      }

      await this.storageService.completeMultipartUpload(
        asset.storageKey,
        session.multipartUploadId,
        parts,
      );
    }

    const storedSize = await this.storageService.getObjectSize(asset.storageKey);

    if (storedSize !== sizeBytes) {
      throw new BadRequestException(
        'Dung lượng tệp trên kho lưu trữ không khớp với tệp đã chọn. Hãy tải lên lại.',
      );
    }

    await this.applyProbeResult(asset);
    session.status = 'completed';
    await this.sessions.save(session);
    await this.assetThumbnails.createThumbnail(asset);
    await this.previewProxies.evaluate(asset);

    return this.toResponse(asset);
  }

  private async toResponse(asset: AssetEntity): Promise<AssetResponse> {
    const projectIds = await this.projectsService.findAssetProjectIds([asset.id]);
    return createAssetResponse(asset, this.storageService, projectIds.get(asset.id) ?? []);
  }

  private validateUploadRequest(request: CreateAssetUploadSessionRequest): void {
    if (!isFilenameMatchingContentType(request.filename, request.contentType)) {
      throw new BadRequestException('Đuôi tệp không khớp với định dạng đã khai báo.');
    }

    if (request.sizeBytes > this.config.maximumUploadBytes) {
      throw new BadRequestException(
        `Tệp vượt quá dung lượng tối đa ${formatGibibytes(this.config.maximumUploadBytes)}.`,
      );
    }
  }

  // Chọn lại đúng tệp (cùng fingerprint) trong thời hạn thì dùng tiếp phiên cũ thay vì tạo asset mới.
  private async findResumableSession(request: CreateAssetUploadSessionRequest) {
    const session = await this.sessions.findOne({
      where: {
        fingerprint: request.fingerprint,
        status: 'uploading',
        expiresAt: MoreThan(new Date()),
      },
      order: { createdAt: 'DESC' },
    });
    const asset = session ? await this.assets.findOneBy({ id: session.assetId }) : null;

    if (
      !session ||
      !asset ||
      asset.status !== 'uploading' ||
      asset.contentType !== request.contentType ||
      Number(asset.sizeBytes) !== request.sizeBytes
    ) {
      return null;
    }

    return { session, asset };
  }

  private async describeSession(
    session: AssetUploadSessionEntity,
    asset: AssetEntity,
  ): Promise<AssetUploadSessionResponse> {
    const sizeBytes = Number(asset.sizeBytes);

    if (session.mode === 'single') {
      const signed = await this.storageService.createPresignedPutUrl({
        contentType: asset.contentType,
        objectKey: asset.storageKey,
      });

      return {
        assetId: asset.id,
        mode: 'single',
        partSize: sizeBytes,
        partCount: 1,
        completedPartNumbers: [],
        uploadUrl: signed.url,
        expiresIn: signed.expiresIn,
      };
    }

    const layout = getMultipartLayout(sizeBytes);
    const storedParts = session.multipartUploadId
      ? await this.storageService.listParts(asset.storageKey, session.multipartUploadId)
      : [];

    return {
      assetId: asset.id,
      mode: 'multipart',
      partSize: layout.partSize,
      partCount: layout.partCount,
      completedPartNumbers: getCompletedPartNumbers(storedParts, sizeBytes),
      uploadUrl: null,
      expiresIn: 0,
    };
  }

  private async getUploadingSession(assetId: string) {
    const asset = await this.assets.findOneBy({ id: assetId });

    if (!asset) {
      throw new NotFoundException('Không tìm thấy tệp phương tiện.');
    }

    const session = await this.sessions.findOne({
      where: { assetId, status: 'uploading' },
      order: { createdAt: 'DESC' },
    });

    if (asset.status !== 'uploading' || !session) {
      throw new ConflictException('Tệp này không còn trong trạng thái đang tải lên.');
    }

    return { asset, session };
  }

  private async applyProbeResult(asset: AssetEntity): Promise<void> {
    const playback = await this.storageService.createPresignedGetUrl(asset.storageKey);
    let probe: MediaProbeResult | null;

    try {
      probe = await this.ffmpegService.probeMedia(playback.url);
    } catch {
      // Lỗi ffprobe có thể chứa URL ký tạm nên không log hoặc trả nguyên văn.
      this.logger.warn(`Asset ${asset.id}: ffprobe không đọc được tệp đã tải lên`);
      probe = null;
    }

    // Tệp âm thanh có thể kèm ảnh bìa (luồng hình) nên chỉ cần có tiếng và thời lượng.
    const isValid =
      probe !== null &&
      (asset.kind === 'audio'
        ? probe.hasAudio && probe.durationSeconds !== null
        : probe.width !== null &&
          probe.height !== null &&
          (asset.kind === 'image' || probe.durationSeconds !== null));

    if (!probe || !isValid) {
      asset.status = 'failed';
      await this.assets.save(asset);
      throw new BadRequestException(invalidMediaMessage);
    }

    asset.status = 'ready';
    asset.durationSeconds = asset.kind === 'image' ? null : probe.durationSeconds;
    asset.width = asset.kind === 'audio' ? null : probe.width;
    asset.height = asset.kind === 'audio' ? null : probe.height;
    asset.videoCodec = asset.kind === 'video' ? probe.videoCodec : null;
    await this.assets.save(asset);
  }
}
