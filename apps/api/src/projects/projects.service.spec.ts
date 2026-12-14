import 'reflect-metadata';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { ProjectTimeline } from '@ag-go-video-editor/shared';
import { FindOperator, type Repository } from 'typeorm';
import { describe, expect, it } from 'vitest';
import type { AssetEntity } from '../assets/entities/asset.entity';
import type { ProjectAssetEntity } from './entities/project-asset.entity';
import type { ProjectEntity } from './entities/project.entity';
import { ProjectsService } from './projects.service';

const videoAssetId = '11111111-1111-4111-8111-111111111111';
const imageAssetId = '22222222-2222-4222-8222-222222222222';
const audioAssetId = '55555555-5555-4555-8555-555555555555';

function createProjectRepository() {
  const rows = new Map<string, ProjectEntity>();
  let clock = 0;

  return {
    rows,
    create: (value: Partial<ProjectEntity>) => ({ ...value }) as ProjectEntity,
    save: async (value: ProjectEntity) => {
      const saved = { ...value, createdAt: new Date(++clock), updatedAt: new Date(clock) };
      rows.set(value.id, saved);
      return saved;
    },
    find: async () => [...rows.values()].sort((a, b) => +b.updatedAt - +a.updatedAt),
    findOneBy: async ({ id }: { id: string }) => {
      const row = rows.get(id);
      return row ? { ...row } : null;
    },
    update: async (criteria: { id: string; version: number }, changes: Partial<ProjectEntity>) => {
      const row = rows.get(criteria.id);

      if (!row || row.version !== criteria.version) {
        return { affected: 0 };
      }

      rows.set(criteria.id, { ...row, ...changes, updatedAt: new Date(++clock) });
      return { affected: 1 };
    },
  };
}

function createAssetRepository(assets: Array<Pick<AssetEntity, 'id' | 'kind' | 'status'>>) {
  return {
    findBy: async ({ id, status }: { id: FindOperator<string[]>; status?: string }) =>
      assets.filter(
        (asset) =>
          (id.value as unknown as string[]).includes(asset.id) &&
          (status === undefined || asset.status === status),
      ),
  };
}

// Bảng liên kết dự án–tệp trong bộ nhớ.
function createProjectAssetRepository() {
  let links: Array<Pick<ProjectAssetEntity, 'projectId' | 'assetId'>> = [];
  const matches = (
    link: (typeof links)[number],
    where: { projectId?: string; assetId?: string | FindOperator<string[]> },
  ) =>
    (where.projectId === undefined || link.projectId === where.projectId) &&
    (where.assetId === undefined ||
      (typeof where.assetId === 'string'
        ? link.assetId === where.assetId
        : (where.assetId.value as unknown as string[]).includes(link.assetId)));

  return {
    get links() {
      return links;
    },
    create: (value: Pick<ProjectAssetEntity, 'projectId' | 'assetId'>) => ({ ...value }),
    save: async (values: Array<Pick<ProjectAssetEntity, 'projectId' | 'assetId'>>) => {
      links.push(...values);
      return values;
    },
    findBy: async (where: { projectId?: string; assetId?: string | FindOperator<string[]> }) =>
      links.filter((link) => matches(link, where)),
    delete: async (where: { projectId: string; assetId: string }) => {
      links = links.filter((link) => !matches(link, where));
    },
    countBy: async (where: { assetId: string }) =>
      links.filter((link) => matches(link, where)).length,
  };
}

function setup() {
  const projects = createProjectRepository();
  const assets = createAssetRepository([
    { id: videoAssetId, kind: 'video', status: 'ready' },
    { id: imageAssetId, kind: 'image', status: 'ready' },
    { id: audioAssetId, kind: 'audio', status: 'ready' },
  ]);
  const projectAssets = createProjectAssetRepository();
  const service = new ProjectsService(
    projects as unknown as Repository<ProjectEntity>,
    assets as unknown as Repository<AssetEntity>,
    projectAssets as unknown as Repository<ProjectAssetEntity>,
  );
  // Dự án thử có sẵn cả ba tệp trong thư viện của nó.
  const createProject = async (name?: string) => {
    const project = await service.createProject(name);
    await service.addAssetsToProject(project.id, [videoAssetId, imageAssetId, audioAssetId]);
    return project;
  };

  return { projects, projectAssets, service, createProject };
}

function timeline(overrides: Partial<ProjectTimeline['tracks'][number]['clips'][number]> = {}) {
  return {
    tracks: [
      {
        id: 'main',
        muted: false,
        clips: [
          {
            id: 'clip-a',
            assetId: videoAssetId,
            kind: 'video' as const,
            start: 0,
            trimStart: 2,
            trimEnd: 8,
            ...overrides,
          },
        ],
      },
      {
        id: 'overlay',
        muted: true,
        clips: [
          {
            id: 'clip-p',
            assetId: imageAssetId,
            kind: 'image' as const,
            start: 3,
            trimStart: 0,
            trimEnd: 5,
          },
        ],
      },
    ],
  };
}

describe('ProjectsService', () => {
  it('tạo dự án mới không tên thì đánh số tiếp theo, track chính rỗng và phiên bản 1', async () => {
    const { service } = setup();

    await service.createProject('Dự án 2');
    await service.createProject('Quảng cáo');
    await expect(service.createProject('  ')).resolves.toMatchObject({ name: 'Dự án 3' });
    await expect(service.createProject()).resolves.toMatchObject({
      name: 'Dự án 4',
      version: 1,
      timeline: { tracks: [{ id: 'main', muted: false, clips: [] }] },
    });
  });

  it('lưu timeline và tên mới thì tăng phiên bản, mở lại thấy đúng nội dung', async () => {
    const { service, createProject } = setup();
    const project = await createProject('Quảng cáo');

    const saved = await service.saveProject(project.id, {
      version: 1,
      name: '  Quảng cáo tết  ',
      timeline: timeline(),
    });

    expect(saved).toMatchObject({ name: 'Quảng cáo tết', version: 2 });
    await expect(service.getProject(project.id)).resolves.toMatchObject({
      version: 2,
      timeline: timeline(),
    });
  });

  it('lưu bằng phiên bản cũ (tab khác đã lưu) thì báo xung đột, không ghi đè', async () => {
    const { service, createProject } = setup();
    const project = await createProject();
    await service.saveProject(project.id, { version: 1, name: 'Bản A', timeline: timeline() });

    await expect(
      service.saveProject(project.id, { version: 1, name: 'Bản B', timeline: timeline() }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(service.getProject(project.id)).resolves.toMatchObject({ name: 'Bản A' });
  });

  it('hai lần lưu cùng lúc với cùng phiên bản thì chỉ một lần thành công', async () => {
    const { service, createProject } = setup();
    const project = await createProject();

    const results = await Promise.allSettled([
      service.saveProject(project.id, { version: 1, name: 'A', timeline: timeline() }),
      service.saveProject(project.id, { version: 1, name: 'B', timeline: timeline() }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
  });

  it('từ chối timeline dùng tệp không còn trong thư viện hoặc sai loại', async () => {
    const { service, createProject } = setup();
    const project = await createProject();

    await expect(
      service.saveProject(project.id, {
        version: 1,
        name: 'A',
        timeline: timeline({ assetId: '33333333-3333-4333-8333-333333333333' }),
      }),
    ).rejects.toThrow('không có trong thư viện của dự án');
    await expect(
      service.saveProject(project.id, {
        version: 1,
        name: 'A',
        timeline: timeline({ kind: 'image' }),
      }),
    ).rejects.toThrow('Loại clip không khớp');
  });

  it('từ chối clip quá ngắn, clip trùng id và track đầu không phải track chính', async () => {
    const { service, createProject } = setup();
    const project = await createProject();
    const save = (value: ProjectTimeline) =>
      service.saveProject(project.id, { version: 1, name: 'A', timeline: value });

    await expect(save(timeline({ trimEnd: 2.05 }))).rejects.toBeInstanceOf(BadRequestException);
    await expect(save(timeline({ id: 'clip-p' }))).rejects.toThrow('trùng id');
    await expect(save({ tracks: [...timeline().tracks].reverse() })).rejects.toThrow('track chính');
  });

  it('lưu tốc độ của clip video; độ dài tối thiểu tính sau khi chia tốc độ; ảnh không có tốc độ', async () => {
    const { service, createProject } = setup();
    const project = await createProject();
    const save = (value: ProjectTimeline) =>
      service.saveProject(project.id, { version: 1, name: 'A', timeline: value });

    await expect(save(timeline({ speed: 2.5 }))).resolves.toMatchObject({
      timeline: { tracks: [{ clips: [{ speed: 2.5 }] }, {}] },
    });

    const other = await createProject();
    const saveOther = (value: ProjectTimeline) =>
      service.saveProject(other.id, { version: 1, name: 'B', timeline: value });

    // 0,5 giây nguồn chạy 10× chỉ còn 0,05 giây trên timeline.
    await expect(saveOther(timeline({ trimEnd: 2.5, speed: 10 }))).rejects.toThrow('0,1 giây');

    const imageWithSpeed = timeline();
    imageWithSpeed.tracks[1]!.clips[0] = { ...imageWithSpeed.tracks[1]!.clips[0]!, speed: 2 };
    await expect(saveOther(imageWithSpeed)).rejects.toThrow('Chỉ clip video và âm thanh');
  });

  it('lưu clip chữ trên track phủ cùng vị trí, kích thước và tỉ lệ khung', async () => {
    const { service, createProject } = setup();
    const project = await createProject();
    const base = timeline();
    const withText = {
      canvas: { width: 1080, height: 1920 },
      tracks: [
        {
          ...base.tracks[0]!,
          clips: [{ ...base.tracks[0]!.clips[0]!, transform: { scale: 0.5, x: 0.2, y: -0.3 } }],
        },
        {
          id: 'text',
          muted: false,
          clips: [
            {
              id: 'clip-t',
              kind: 'text' as const,
              start: 1,
              trimStart: 0,
              trimEnd: 5,
              text: { content: 'Xin chào', size: 12, color: '#FFCC00', bold: true },
            },
          ],
        },
      ],
    };

    await expect(
      service.saveProject(project.id, { version: 1, name: 'A', timeline: withText }),
    ).resolves.toMatchObject({ version: 2, timeline: withText });
  });

  it('từ chối clip chữ trên track chính hoặc thiếu nội dung', async () => {
    const { service, createProject } = setup();
    const project = await createProject();
    const textClip = { id: 'clip-t', kind: 'text' as const, start: 0, trimStart: 0, trimEnd: 5 };

    await expect(
      service.saveProject(project.id, {
        version: 1,
        name: 'A',
        timeline: {
          tracks: [
            {
              id: 'main',
              muted: false,
              clips: [
                { ...textClip, text: { content: 'x', size: 10, color: '#FFFFFF', bold: true } },
              ],
            },
          ],
        },
      }),
    ).rejects.toThrow('track phủ');
    await expect(
      service.saveProject(project.id, {
        version: 1,
        name: 'A',
        timeline: {
          tracks: [
            { id: 'main', muted: false, clips: [] },
            { id: 't', muted: false, clips: [textClip] },
          ],
        },
      }),
    ).rejects.toThrow('có nội dung');
  });

  it('lưu track âm thanh cùng âm lượng và fade; từ chối clip đặt sai loại track', async () => {
    const { service, createProject } = setup();
    const project = await createProject();
    const base = timeline({ volume: 0.4, fadeIn: 1.5 });
    const audioClip = {
      id: 'clip-m',
      assetId: audioAssetId,
      kind: 'audio' as const,
      start: 0,
      trimStart: 0,
      trimEnd: 30,
      volume: 0.8,
      fadeIn: 2,
      fadeOut: 3,
    };
    const withMusic = {
      tracks: [
        ...base.tracks,
        { id: 'music', kind: 'audio' as const, muted: false, clips: [audioClip] },
      ],
    };
    const save = (value: ProjectTimeline) =>
      service.saveProject(project.id, { version: 1, name: 'A', timeline: value });

    await expect(
      save({ tracks: [base.tracks[0]!, { id: 'x', muted: false, clips: [audioClip] }] }),
    ).rejects.toThrow('track âm thanh');
    await expect(
      save({
        tracks: [
          base.tracks[0]!,
          { id: 'music', kind: 'audio', muted: false, clips: [base.tracks[1]!.clips[0]!] },
        ],
      }),
    ).rejects.toThrow('track âm thanh');
    await expect(save({ tracks: [{ ...base.tracks[0]!, kind: 'audio' }] })).rejects.toThrow(
      'track chính',
    );
    await expect(save(withMusic)).resolves.toMatchObject({ version: 2, timeline: withMusic });
  });

  it('từ chối tệp đã tải lên nhưng chưa có trong thư viện của dự án', async () => {
    const { service } = setup();
    const project = await service.createProject();

    await expect(
      service.saveProject(project.id, { version: 1, name: 'A', timeline: timeline() }),
    ).rejects.toThrow('không có trong thư viện của dự án');
  });

  it('thêm tệp có sẵn vào dự án không trùng; tệp không tồn tại thì báo 404', async () => {
    const { service, projectAssets } = setup();
    const project = await service.createProject();

    await service.addAssetsToProject(project.id, [videoAssetId, videoAssetId]);
    await service.addAssetsToProject(project.id, [videoAssetId, imageAssetId]);

    expect(projectAssets.links).toEqual([
      { projectId: project.id, assetId: videoAssetId },
      { projectId: project.id, assetId: imageAssetId },
    ]);
    await expect(service.listProjectAssetIds(project.id)).resolves.toEqual([
      videoAssetId,
      imageAssetId,
    ]);
    await expect(
      service.addAssetsToProject(project.id, ['66666666-6666-4666-8666-666666666666']),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('gỡ tệp khỏi dự án: chặn khi timeline đang dùng, trả về số dự án còn giữ tệp', async () => {
    const { service, createProject } = setup();
    const used = await createProject('Đang dùng');
    const other = await createProject('Khác');
    await service.saveProject(used.id, { version: 1, name: 'Đang dùng', timeline: timeline() });

    await expect(service.removeAssetFromProject(used.id, videoAssetId)).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(service.removeAssetFromProject(other.id, videoAssetId)).resolves.toBe(1);
    await expect(service.findAssetProjectIds([videoAssetId, audioAssetId])).resolves.toEqual(
      new Map([
        [videoAssetId, [used.id]],
        [audioAssetId, [used.id, other.id]],
      ]),
    );
  });

  it('mở dự án không tồn tại thì báo 404', async () => {
    const { service } = setup();

    await expect(service.getProject('44444444-4444-4444-8444-444444444444')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
