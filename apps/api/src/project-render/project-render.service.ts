import type {
  ProjectRenderResolution,
  ProjectRenderResponse,
  ProjectRenderStatus,
} from '@ag-go-video-editor/shared';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { AssetEntity } from '../assets/entities/asset.entity';
import { FfmpegService } from '../ffmpeg/ffmpeg.service';
import { toExportMediaFile, toExportProjectName } from '../project-export/export-names';
import { ProjectExportSourcesService } from '../project-export/project-export-sources.service';
import { StorageService } from '../storage/storage.service';
import { PROJECT_RENDER_CONFIG, type ProjectRenderConfig } from './project-render.config';
import { buildRenderArguments } from './render-ffmpeg';
import {
  RenderPlanError,
  toRenderPlan,
  type RenderPlan,
  type RenderTextLayer,
} from './render-plan';
import { buildTrackSubtitles, getSubtitleFontFiles } from './render-subtitles';

export interface ProjectRenderFile {
  path: string;
  sizeBytes: number;
  fileName: string;
}

interface RenderJob {
  id: string;
  projectId: string;
  status: ProjectRenderStatus;
  progress: number;
  plan: RenderPlan;
  assets: Map<string, AssetEntity>;
  fileName: string;
  workDirectory: string | null;
  outputPath: string | null;
  sizeBytes: number | null;
  error: string | null;
  abort: AbortController;
  lastPolledAt: number;
  finishedAt: number | null;
  // Xong khi lượt dựng đã dừng hẳn và dọn thư mục nếu thất bại/bị hủy; lượt đang chờ thì xong ngay.
  settled: Promise<void>;
}

// Lỗi đã có thông báo tiếng Việt an toàn để hiện cho người dùng.
class RenderStepError extends Error {}

export const renderWorkDirectoryPrefix = 'ag-go-project-render-';
// Web hỏi tiến độ mỗi giây; quá lâu không hỏi coi như trang đã đóng, dừng để khỏi tốn CPU.
export const abandonedRenderAfterMs = 60_000;
// Giữ tệp đã xuất để tải lại nếu lần tải trước hỏng.
export const keepFinishedRenderMs = 30 * 60_000;
const sweepIntervalMs = 15_000;
// Phần tiến độ dành cho bước tải tệp gốc từ R2; phần còn lại là ffmpeg dựng video.
const downloadProgressShare = 0.2;
// Thư mục con (trong thư mục làm việc) chứa font chữ cho libass.
const subtitleFontsDirectory = 'fonts';
// Ước lượng dư dung lượng MP4 (~12 Mbps ở 1080p) để kiểm ổ đĩa trước khi tải tệp gốc.
const estimatedOutputBytesPerSecondAt1080p = 1.5 * 1024 * 1024;

const isRunning = (job: RenderJob): boolean =>
  job.status === 'preparing' || job.status === 'rendering';
const isActive = (job: RenderJob): boolean => job.status === 'queued' || isRunning(job);

@Injectable()
export class ProjectRenderService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ProjectRenderService.name);
  private readonly jobs = new Map<string, RenderJob>();
  private sweepTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly exportSources: ProjectExportSourcesService,
    private readonly storageService: StorageService,
    private readonly ffmpegService: FfmpegService,
    @Inject(PROJECT_RENDER_CONFIG) private readonly config: ProjectRenderConfig,
  ) {}

  // API tắt ngang giữa lượt xuất thì thư mục tạm còn sót lại; dọn khi khởi động.
  async onModuleInit(): Promise<void> {
    const root = tmpdir();
    const entries = await readdir(root).catch(() => []);

    await Promise.all(
      entries
        .filter((entry) => entry.startsWith(renderWorkDirectoryPrefix))
        .map((entry) => this.removeDirectory(join(root, entry))),
    );
    this.sweepTimer = setInterval(() => void this.sweep(), sweepIntervalMs);
    this.sweepTimer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
    }

    await Promise.all([...this.jobs.keys()].map((id) => this.discardRender(id)));
  }

  async startRender(
    projectId: string,
    resolution: ProjectRenderResolution,
  ): Promise<ProjectRenderResponse> {
    this.assertQueueHasRoom();
    const { project, assets } = await this.exportSources.loadProject(projectId);
    let plan: RenderPlan;

    try {
      plan = toRenderPlan(project.timeline, assets, resolution);
    } catch (error) {
      if (error instanceof RenderPlanError) {
        throw new BadRequestException(error.message);
      }

      throw error;
    }

    if (plan.durationSeconds > this.config.maximumDurationSeconds) {
      throw new BadRequestException(
        `Video dài quá ${Math.floor(this.config.maximumDurationSeconds / 60)} phút; máy chủ chưa nhận xuất video dài như vậy.`,
      );
    }

    // Kiểm lại sau khi đọc DB vì yêu cầu khác có thể đã vào hàng trong lúc chờ.
    this.assertQueueHasRoom();
    const job: RenderJob = {
      id: randomUUID(),
      projectId,
      status: 'queued',
      progress: 0,
      plan,
      assets,
      fileName: `${toExportProjectName(project.name, project.id)}.mp4`,
      workDirectory: null,
      outputPath: null,
      sizeBytes: null,
      error: null,
      abort: new AbortController(),
      lastPolledAt: Date.now(),
      finishedAt: null,
      settled: Promise.resolve(),
    };

    this.jobs.set(job.id, job);
    this.startQueuedJobs();
    return this.toResponse(job);
  }

  getRender(id: string): ProjectRenderResponse {
    const job = this.requireJob(id);
    job.lastPolledAt = Date.now();
    return this.toResponse(job);
  }

  getRenderFile(id: string): ProjectRenderFile {
    const job = this.requireJob(id);

    if (job.status !== 'completed' || !job.outputPath || job.sizeBytes === null) {
      throw new ConflictException('Video chưa xuất xong.');
    }

    return { path: job.outputPath, sizeBytes: job.sizeBytes, fileName: job.fileName };
  }

  // Người dùng đóng hộp thoại hoặc API tắt: dừng nếu đang chạy, đợi dừng hẳn rồi xóa tệp tạm.
  async discardRender(id: string): Promise<void> {
    const job = this.jobs.get(id);

    if (!job) {
      return;
    }

    this.jobs.delete(id);
    job.abort.abort();
    await job.settled;
    await this.removeWorkDirectory(job);
  }

  async sweep(now = Date.now()): Promise<void> {
    for (const job of [...this.jobs.values()]) {
      if (isActive(job) && now - job.lastPolledAt > abandonedRenderAfterMs) {
        this.logger.warn(`Lượt xuất ${job.id}: trang không còn hỏi tiến độ, bỏ lượt`);
        this.cancel(job);
      } else if (job.finishedAt !== null && now - job.finishedAt > keepFinishedRenderMs) {
        await this.discardRender(job.id);
      }
    }
  }

  private cancel(job: RenderJob): void {
    job.abort.abort();

    // Lượt đang chờ chưa có tiến trình nào để tự kết thúc nên đánh dấu hủy ngay.
    if (job.status === 'queued') {
      job.status = 'cancelled';
      job.finishedAt = Date.now();
    }
  }

  private assertQueueHasRoom(): void {
    const queued = [...this.jobs.values()].filter((job) => job.status === 'queued').length;

    if (queued >= this.config.maximumQueueLength) {
      throw new ConflictException(
        `Hàng đợi xuất video đang đầy (${queued} lượt). Thử lại sau ít phút.`,
      );
    }
  }

  // Map giữ thứ tự thêm vào nên lượt chờ lâu nhất được chạy trước.
  private startQueuedJobs(): void {
    const jobs = [...this.jobs.values()];
    let running = jobs.filter(isRunning).length;

    for (const job of jobs) {
      if (running >= this.config.concurrency) {
        return;
      }

      if (job.status === 'queued') {
        job.status = 'preparing';
        job.lastPolledAt = Date.now();
        job.settled = this.run(job).finally(() => this.startQueuedJobs());
        running += 1;
      }
    }
  }

  private requireJob(id: string): RenderJob {
    const job = this.jobs.get(id);

    if (!job) {
      throw new NotFoundException('Lượt xuất không còn trên máy chủ (đã hết hạn). Hãy xuất lại.');
    }

    return job;
  }

  private async run(job: RenderJob): Promise<void> {
    const { signal } = job.abort;

    try {
      await this.assertDiskSpace(job);
      job.workDirectory = await mkdtemp(join(tmpdir(), renderWorkDirectoryPrefix));
      const mediaFiles = await this.downloadMedia(job);
      const audioAssetIds = await this.findAudioAssets(job, mediaFiles);
      const subtitleFiles = await this.writeSubtitles(job);

      job.status = 'rendering';
      job.progress = downloadProgressShare;
      job.outputPath = join(job.workDirectory, 'output.mp4');

      try {
        await this.ffmpegService.renderVideo(
          buildRenderArguments(
            job.plan,
            {
              mediaFiles,
              audioAssetIds,
              subtitleFiles,
              fontsDirectory: subtitleFontsDirectory,
              outputFile: 'output.mp4',
            },
            this.config.threads,
          ),
          {
            cwd: job.workDirectory,
            signal,
            maxCores: this.config.threads,
            onProgress: (seconds) => {
              const rendered = Math.min(1, seconds / job.plan.durationSeconds);
              job.progress = downloadProgressShare + (1 - downloadProgressShare) * rendered;
            },
          },
        );
      } catch (error) {
        if (signal.aborted) {
          throw error;
        }

        this.logFailure(job, error);
        throw new RenderStepError('Không dựng được video. Thử xuất lại.');
      }

      job.sizeBytes = (await stat(job.outputPath)).size;
      job.status = 'completed';
      job.progress = 1;
      this.logger.log(`Lượt xuất ${job.id}: xong ${job.sizeBytes} byte`);
    } catch (error) {
      if (signal.aborted) {
        job.status = 'cancelled';
      } else {
        job.status = 'failed';
        job.error =
          error instanceof RenderStepError ? error.message : 'Xuất video thất bại. Thử xuất lại.';

        if (!(error instanceof RenderStepError)) {
          this.logFailure(job, error);
        }
      }

      job.outputPath = null;
      await this.removeWorkDirectory(job);
    } finally {
      job.finishedAt = Date.now();
    }
  }

  private usedAssets(job: RenderJob): AssetEntity[] {
    return job.plan.assetIds.flatMap((id) => {
      const asset = job.assets.get(id);
      return asset ? [asset] : [];
    });
  }

  // Kiểm trước khi tải: thiếu chỗ giữa chừng làm hỏng lượt xuất và có thể ảnh hưởng dịch vụ khác.
  private async assertDiskSpace(job: RenderJob): Promise<void> {
    const sourceBytes = this.usedAssets(job).reduce(
      (sum, asset) => sum + Number(asset.sizeBytes),
      0,
    );
    const pixelRatio = (job.plan.canvas.width * job.plan.canvas.height) / (1920 * 1080);
    const outputBytes =
      job.plan.durationSeconds * estimatedOutputBytesPerSecondAt1080p * Math.max(1, pixelRatio);
    const disk = await statfs(tmpdir());
    const freeBytes = disk.bavail * disk.bsize;

    if (freeBytes < sourceBytes + outputBytes + this.config.diskReserveBytes) {
      this.logger.warn(
        `Lượt xuất ${job.id}: ổ đĩa còn ${freeBytes} byte, cần ${Math.round(sourceBytes + outputBytes)} + dự phòng ${this.config.diskReserveBytes}`,
      );
      throw new RenderStepError(
        'Máy chủ không đủ dung lượng trống để xuất video này. Hãy báo quản trị viên.',
      );
    }
  }

  // Tải tuần tự: ổn định hơn khi mạng tới R2 chập chờn, và tiến độ tăng theo dung lượng đã tải.
  private async downloadMedia(job: RenderJob): Promise<Map<string, string>> {
    const used = this.usedAssets(job);
    const totalBytes = used.reduce((sum, asset) => sum + Number(asset.sizeBytes), 0) || 1;
    const files = new Map<string, string>();
    let downloadedBytes = 0;

    await mkdir(join(this.requireWorkDirectory(job), 'media'));

    for (const asset of used) {
      const file = `media/${toExportMediaFile(asset)}`;

      try {
        await this.storageService.downloadObjectToFile(
          asset.storageKey,
          join(this.requireWorkDirectory(job), file),
          {
            signal: job.abort.signal,
            onBytes: (byteLength) => {
              downloadedBytes += byteLength;
              job.progress =
                (downloadProgressShare * Math.min(downloadedBytes, totalBytes)) / totalBytes;
            },
          },
        );
      } catch (error) {
        if (job.abort.signal.aborted) {
          throw error;
        }

        this.logFailure(job, error);
        throw new RenderStepError('Không tải được tệp gốc từ kho lưu trữ. Thử xuất lại.');
      }

      files.set(asset.id, file);
    }

    return files;
  }

  // Đọc lỗi thì coi như video không có tiếng: vẫn xuất được hình.
  private async findAudioAssets(
    job: RenderJob,
    mediaFiles: Map<string, string>,
  ): Promise<Set<string>> {
    const withAudio = new Set<string>();

    for (const [assetId, file] of mediaFiles) {
      const kind = job.assets.get(assetId)?.kind;

      // Tệp âm thanh đã được kiểm có tiếng lúc tải lên.
      if (kind === 'audio') {
        withAudio.add(assetId);
        continue;
      }

      if (kind !== 'video') {
        continue;
      }

      try {
        if (await this.ffmpegService.probeAudio(join(this.requireWorkDirectory(job), file))) {
          withAudio.add(assetId);
        }
      } catch {
        this.logger.warn(`Lượt xuất ${job.id}: không đọc được tiếng của asset ${assetId}`);
      }
    }

    return withAudio;
  }

  // Ghi tệp ASS của từng track có chữ và chép font đang dùng vào thư mục fonts cho libass.
  private async writeSubtitles(job: RenderJob): Promise<Map<number, string>> {
    const files = new Map<number, string>();
    const workDirectory = this.requireWorkDirectory(job);
    const fontsDirectory = join(workDirectory, subtitleFontsDirectory);
    const textLayers = job.plan.tracks.flatMap((track) =>
      track.layers.filter((layer): layer is RenderTextLayer => layer.type === 'text'),
    );

    await mkdir(fontsDirectory, { recursive: true });

    for (const fontFile of getSubtitleFontFiles(textLayers)) {
      await copyFile(fontFile, join(fontsDirectory, basename(fontFile)));
    }

    for (const [trackIndex, track] of job.plan.tracks.entries()) {
      const trackTextLayers = track.layers.filter(
        (layer): layer is RenderTextLayer => layer.type === 'text',
      );

      if (trackTextLayers.length > 0) {
        const file = `text-${trackIndex}.ass`;
        await writeFile(
          join(workDirectory, file),
          buildTrackSubtitles(trackTextLayers, job.plan.canvas),
          'utf8',
        );
        files.set(trackIndex, file);
      }
    }

    return files;
  }

  private requireWorkDirectory(job: RenderJob): string {
    if (!job.workDirectory) {
      throw new Error('Thiếu thư mục làm việc của lượt xuất.');
    }

    return job.workDirectory;
  }

  private async removeWorkDirectory(job: RenderJob): Promise<void> {
    if (job.workDirectory) {
      await this.removeDirectory(job.workDirectory);
      job.workDirectory = null;
    }
  }

  private async removeDirectory(directory: string): Promise<void> {
    try {
      await rm(directory, { recursive: true, force: true, maxRetries: 3 });
    } catch (error) {
      this.logger.error(
        `Không xóa được thư mục xuất tạm ${directory}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private logFailure(job: RenderJob, error: unknown): void {
    this.logger.error(
      `Lượt xuất ${job.id} (dự án ${job.projectId}) thất bại`,
      error instanceof Error ? error.stack : String(error),
    );
  }

  private getQueuePosition(job: RenderJob): number | null {
    if (job.status !== 'queued') {
      return null;
    }

    const queued = [...this.jobs.values()].filter((other) => other.status === 'queued');
    return queued.indexOf(job) + 1;
  }

  private toResponse(job: RenderJob): ProjectRenderResponse {
    return {
      id: job.id,
      status: job.status,
      queuePosition: this.getQueuePosition(job),
      progress: Number(job.progress.toFixed(4)),
      width: job.plan.canvas.width,
      height: job.plan.canvas.height,
      fps: job.plan.fps,
      durationSeconds: job.plan.durationSeconds,
      fileName: job.fileName,
      sizeBytes: job.sizeBytes,
      error: job.error,
    };
  }
}
