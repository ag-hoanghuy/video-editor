import 'reflect-metadata';
import type { Repository } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import type { ProjectsService } from '../projects/projects.service';
import type { StorageService } from '../storage/storage.service';
import { AssetsService } from './assets.service';
import type { AssetUploadSessionEntity } from './entities/asset-upload-session.entity';
import type { AssetEntity } from './entities/asset.entity';

const projectId = '33333333-3333-4333-8333-333333333333';
const assetId = '11111111-1111-4111-8111-111111111111';

function setup(remainingProjects: number) {
  const asset = {
    id: assetId,
    storageKey: 'video-editor/assets/a/original.mp4',
    thumbnailKey: 'video-editor/assets/a/thumbnail.jpg',
    proxyKey: null,
  } as AssetEntity;
  const assets = {
    findOneBy: vi.fn(async () => asset),
    delete: vi.fn(async () => undefined),
  };
  const sessions = { findBy: vi.fn(async () => []) };
  const storage = { deleteObject: vi.fn(async () => undefined) };
  const projects = {
    removeAssetFromProject: vi.fn(async () => remainingProjects),
    findProjectNamesUsingAsset: vi.fn(async () => []),
  };
  const service = new AssetsService(
    assets as unknown as Repository<AssetEntity>,
    sessions as unknown as Repository<AssetUploadSessionEntity>,
    storage as unknown as StorageService,
    projects as unknown as ProjectsService,
  );

  return { assets, storage, projects, service };
}

describe('AssetsService.removeFromProject', () => {
  it('còn dự án khác giữ tệp thì chỉ gỡ khỏi dự án, không xóa khỏi kho', async () => {
    const { assets, storage, projects, service } = setup(1);

    await expect(service.removeFromProject(projectId, assetId)).resolves.toEqual({
      deleted: false,
    });
    expect(projects.removeAssetFromProject).toHaveBeenCalledWith(projectId, assetId);
    expect(storage.deleteObject).not.toHaveBeenCalled();
    expect(assets.delete).not.toHaveBeenCalled();
  });

  it('không còn dự án nào giữ thì xóa hẳn tệp gốc và ảnh xem trước', async () => {
    const { assets, storage, service } = setup(0);

    await expect(service.removeFromProject(projectId, assetId)).resolves.toEqual({
      deleted: true,
    });
    expect(storage.deleteObject.mock.calls).toEqual([
      ['video-editor/assets/a/original.mp4'],
      ['video-editor/assets/a/thumbnail.jpg'],
    ]);
    expect(assets.delete).toHaveBeenCalledWith({ id: assetId });
  });
});
