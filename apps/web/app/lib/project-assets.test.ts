import type { AssetResponse, ProjectSummary } from '@ag-go-video-editor/shared';
import { describe, expect, it } from 'vitest';
import { groupOtherProjectAssets } from './project-assets';

const project = (id: string, name: string): ProjectSummary => ({
  id,
  name,
  version: 1,
  updatedAt: '2026-12-14T00:00:00.000Z',
});
const asset = (id: string, projectIds: string[], status: AssetResponse['status'] = 'ready') =>
  ({ id, filename: `${id}.mp4`, status, projectIds }) as AssetResponse;

describe('groupOtherProjectAssets', () => {
  it('chỉ lấy tệp đã tải xong ở dự án khác mà dự án này chưa có, xếp theo từng dự án', () => {
    const groups = groupOtherProjectAssets(
      [
        asset('a', ['p1']),
        asset('b', ['p1', 'current']),
        asset('c', ['p2', 'p1']),
        asset('d', ['p2'], 'uploading'),
      ],
      [project('current', 'Đang mở'), project('p1', 'Dự án 1'), project('p2', 'Dự án 2')],
      'current',
    );

    expect(
      groups.map((group) => [group.project.name, group.assets.map((item) => item.id)]),
    ).toEqual([
      ['Dự án 1', ['a', 'c']],
      ['Dự án 2', ['c']],
    ]);
  });

  it('không có dự án khác hoặc không còn tệp để lấy thì rỗng', () => {
    expect(
      groupOtherProjectAssets([asset('a', ['current'])], [project('current', 'A')], 'current'),
    ).toEqual([]);
  });
});
