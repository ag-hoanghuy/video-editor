import type {
  ListProjectsResponse,
  ProjectResponse,
  ProjectSummary,
  ProjectTimeline,
  SaveProjectRequest,
} from '@ag-go-video-editor/shared';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { In, type Repository } from 'typeorm';
import { AssetEntity } from '../assets/entities/asset.entity';
import { getClipTimelineDuration } from '../project-export/clip-timing';
import { ProjectAssetEntity } from './entities/project-asset.entity';
import { ProjectEntity } from './entities/project.entity';

// Dự án mới không đặt tên thì đánh số tiếp theo ("Dự án 1", "Dự án 2"…) để không trùng tên.
const numberedProjectName = /^Dự án (\d+)$/;
export const mainProjectTrackId = 'main';

// Trùng với độ dài clip tối thiểu ở web; cho sai số làm tròn số thực.
const minimumClipDuration = 0.1 - 0.000001;
const projectConflictMessage =
  'Dự án đã được lưu ở nơi khác (tab hoặc máy khác). Tải lại để xem bản mới nhất.';

function toProjectSummary(project: ProjectEntity): ProjectSummary {
  return {
    id: project.id,
    name: project.name,
    version: project.version,
    updatedAt: project.updatedAt.toISOString(),
  };
}

function toProjectResponse(project: ProjectEntity): ProjectResponse {
  return {
    ...toProjectSummary(project),
    timeline: project.timeline,
    createdAt: project.createdAt.toISOString(),
  };
}

function createEmptyTimeline(): ProjectTimeline {
  return { tracks: [{ id: mainProjectTrackId, muted: false, clips: [] }] };
}

@Injectable()
export class ProjectsService {
  constructor(
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    @InjectRepository(AssetEntity) private readonly assets: Repository<AssetEntity>,
    @InjectRepository(ProjectAssetEntity)
    private readonly projectAssets: Repository<ProjectAssetEntity>,
  ) {}

  async listProjects(): Promise<ListProjectsResponse> {
    const projects = await this.projects.find({ order: { updatedAt: 'DESC' } });
    return { projects: projects.map(toProjectSummary) };
  }

  async createProject(name?: string): Promise<ProjectResponse> {
    const project = await this.projects.save(
      this.projects.create({
        id: randomUUID(),
        name: name?.trim() || (await this.getNextProjectName()),
        timeline: createEmptyTimeline(),
        version: 1,
      }),
    );

    return toProjectResponse(project);
  }

  async getProject(projectId: string): Promise<ProjectResponse> {
    return toProjectResponse(await this.findProject(projectId));
  }

  async saveProject(projectId: string, request: SaveProjectRequest): Promise<ProjectResponse> {
    const project = await this.findProject(projectId);

    if (project.version !== request.version) {
      throw new ConflictException(projectConflictMessage);
    }

    const name = request.name.trim();

    if (!name) {
      throw new BadRequestException('Tên dự án không được để trống.');
    }

    this.validateTimelineStructure(request.timeline);
    await this.validateTimelineAssets(projectId, request.timeline);

    // Cập nhật có điều kiện theo version: hai lần lưu cùng lúc thì chỉ một lần thành công.
    const result = await this.projects.update(
      { id: projectId, version: request.version },
      { name, timeline: request.timeline, version: request.version + 1 },
    );

    if (!result.affected) {
      throw new ConflictException(projectConflictMessage);
    }

    return toProjectResponse(await this.findProject(projectId));
  }

  async findProjectNamesUsingAsset(assetId: string): Promise<string[]> {
    const projects = await this.projects
      .createQueryBuilder('project')
      .select(['project.id', 'project.name'])
      .where(
        `jsonb_path_exists(project.timeline, '$.tracks[*].clips[*] ? (@.assetId == $assetId)', jsonb_build_object('assetId', CAST(:assetId AS text)))`,
        { assetId },
      )
      .getMany();

    return projects.map((project) => project.name);
  }

  async assertProjectExists(projectId: string): Promise<void> {
    await this.findProject(projectId);
  }

  async listProjectAssetIds(projectId: string): Promise<string[]> {
    await this.findProject(projectId);
    const links = await this.projectAssets.findBy({ projectId });
    return links.map((link) => link.assetId);
  }

  // Dự án chứa từng tệp, để thư viện biết tệp nào lấy được từ dự án khác.
  async findAssetProjectIds(assetIds: readonly string[]): Promise<Map<string, string[]>> {
    const links =
      assetIds.length > 0 ? await this.projectAssets.findBy({ assetId: In([...assetIds]) }) : [];
    const result = new Map<string, string[]>(assetIds.map((assetId) => [assetId, []]));

    for (const link of links) {
      result.get(link.assetId)?.push(link.projectId);
    }

    return result;
  }

  async addAssetsToProject(projectId: string, assetIds: readonly string[]): Promise<void> {
    await this.findProject(projectId);
    const uniqueIds = [...new Set(assetIds)];
    const assets = await this.assets.findBy({ id: In(uniqueIds) });

    if (assets.length !== uniqueIds.length) {
      throw new NotFoundException('Không tìm thấy tệp phương tiện.');
    }

    const existing = new Set(
      (await this.projectAssets.findBy({ projectId, assetId: In(uniqueIds) })).map(
        (link) => link.assetId,
      ),
    );
    const missing = uniqueIds.filter((assetId) => !existing.has(assetId));

    if (missing.length > 0) {
      await this.projectAssets.save(
        missing.map((assetId) => this.projectAssets.create({ projectId, assetId })),
      );
    }
  }

  // Gỡ tệp khỏi thư viện dự án; trả về số dự án còn giữ tệp (0 thì có thể xóa hẳn tệp).
  async removeAssetFromProject(projectId: string, assetId: string): Promise<number> {
    const project = await this.findProject(projectId);
    const isUsed = project.timeline.tracks.some((track) =>
      track.clips.some((clip) => clip.assetId === assetId),
    );

    if (isUsed) {
      throw new ConflictException('Tệp đang được dùng trên dòng thời gian của dự án này.');
    }

    await this.projectAssets.delete({ projectId, assetId });
    return this.projectAssets.countBy({ assetId });
  }

  private async getNextProjectName(): Promise<string> {
    const projects = await this.projects.find({ select: { name: true } });
    const numbers = projects.map((project) =>
      Number(numberedProjectName.exec(project.name)?.[1] ?? 0),
    );
    return `Dự án ${Math.max(0, ...numbers) + 1}`;
  }

  private async findProject(projectId: string): Promise<ProjectEntity> {
    const project = await this.projects.findOneBy({ id: projectId });

    if (!project) {
      throw new NotFoundException('Không tìm thấy dự án.');
    }

    return project;
  }

  private validateTimelineStructure(timeline: ProjectTimeline): void {
    if (timeline.tracks[0]?.id !== mainProjectTrackId || timeline.tracks[0].kind === 'audio') {
      throw new BadRequestException('Track đầu tiên phải là track chính.');
    }

    const trackIds = new Set<string>();
    const clipIds = new Set<string>();

    for (const track of timeline.tracks) {
      if (trackIds.has(track.id)) {
        throw new BadRequestException('Dự án có track trùng id.');
      }

      trackIds.add(track.id);

      for (const clip of track.clips) {
        if (clipIds.has(clip.id)) {
          throw new BadRequestException('Dự án có clip trùng id.');
        }

        clipIds.add(clip.id);

        if ((clip.kind === 'audio') !== (track.kind === 'audio')) {
          throw new BadRequestException(
            'Clip âm thanh chỉ nằm trên track âm thanh, và track âm thanh chỉ chứa clip âm thanh.',
          );
        }

        if (clip.kind === 'text' && (track === timeline.tracks[0] || !clip.text || clip.assetId)) {
          throw new BadRequestException(
            'Clip chữ phải nằm trên track phủ, có nội dung và không gắn tệp.',
          );
        }

        if (clip.speed !== undefined && clip.kind !== 'video' && clip.kind !== 'audio') {
          throw new BadRequestException('Chỉ clip video và âm thanh mới đổi được tốc độ.');
        }

        if (getClipTimelineDuration(clip) < minimumClipDuration) {
          throw new BadRequestException('Có clip ngắn hơn 0,1 giây hoặc điểm cắt không hợp lệ.');
        }
      }
    }
  }

  // Clip chỉ dùng được tệp đã tải xong và nằm trong thư viện của chính dự án.
  private async validateTimelineAssets(
    projectId: string,
    timeline: ProjectTimeline,
  ): Promise<void> {
    const clips = timeline.tracks
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind !== 'text');
    const assetIds = [...new Set(clips.map((clip) => clip.assetId ?? ''))];

    if (assetIds.length === 0) {
      return;
    }

    const assets = await this.assets.findBy({ id: In(assetIds), status: 'ready' });
    const linked = new Set(
      (await this.projectAssets.findBy({ projectId, assetId: In(assetIds) })).map(
        (link) => link.assetId,
      ),
    );
    const assetKinds = new Map(
      assets.filter((asset) => linked.has(asset.id)).map((asset) => [asset.id, asset.kind]),
    );

    for (const clip of clips) {
      const kind = assetKinds.get(clip.assetId ?? '');

      if (!kind) {
        throw new BadRequestException(
          'Dự án dùng tệp không có trong thư viện của dự án hoặc chưa tải lên xong.',
        );
      }

      if (kind !== clip.kind) {
        throw new BadRequestException('Loại clip không khớp với tệp trong thư viện.');
      }
    }
  }
}
