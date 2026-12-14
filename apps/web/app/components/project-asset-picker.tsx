import type { AssetResponse } from '@ag-go-video-editor/shared';
import { Checkbox, Modal } from 'antd';
import { ImageIcon, Music } from 'lucide-react';
import { useEffect, useState } from 'react';
import { addProjectAssets, listAssets } from '../lib/assets-api';
import { formatMediaDuration } from '../lib/local-media';
import { groupOtherProjectAssets, type ProjectAssetGroup } from '../lib/project-assets';
import { listProjects } from '../lib/projects-api';

interface ProjectAssetPickerProps {
  open: boolean;
  projectId: string;
  onClose: () => void;
  onAdded: (assets: AssetResponse[]) => void;
}

type PickerData =
  { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; groups: ProjectAssetGroup[] };

function AssetThumbnail({ asset }: { asset: AssetResponse }) {
  const imageUrl = asset.kind === 'image' ? asset.contentUrl : asset.thumbnailUrl;

  return imageUrl ? (
    <span
      className="project-asset-thumbnail"
      style={{ backgroundImage: `url(${imageUrl})` }}
      aria-hidden="true"
    />
  ) : (
    <span className="project-asset-thumbnail" aria-hidden="true">
      {asset.kind === 'audio' ? <Music size={16} /> : <ImageIcon size={16} />}
    </span>
  );
}

// Thêm tệp đã tải lên ở dự án khác vào thư viện dự án này mà không cần tải lại.
export function ProjectAssetPicker({ open, projectId, onClose, onAdded }: ProjectAssetPickerProps) {
  const [data, setData] = useState<PickerData>({ kind: 'loading' });
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    const controller = new AbortController();

    Promise.all([listAssets(controller.signal), listProjects(controller.signal)])
      .then(([{ assets }, projects]) => {
        setData({ kind: 'ready', groups: groupOtherProjectAssets(assets, projects, projectId) });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setData({ kind: 'error' });
        }
      });

    return () => controller.abort();
  }, [open, projectId]);

  const close = () => {
    setData({ kind: 'loading' });
    setSelectedIds(new Set());
    setSaveError(null);
    onClose();
  };

  const toggle = (assetId: string, checked: boolean) => {
    setSelectedIds((current) => {
      const next = new Set(current);

      if (checked) {
        next.add(assetId);
      } else {
        next.delete(assetId);
      }

      return next;
    });
  };

  const handleAdd = async () => {
    if (data.kind !== 'ready') {
      return;
    }

    const assets = [
      ...new Map(
        data.groups
          .flatMap((group) => group.assets)
          .filter((asset) => selectedIds.has(asset.id))
          .map((asset) => [asset.id, asset]),
      ).values(),
    ];
    setIsSaving(true);

    try {
      await addProjectAssets(
        projectId,
        assets.map((asset) => asset.id),
      );
      onAdded(assets.map((asset) => ({ ...asset, projectIds: [...asset.projectIds, projectId] })));
      close();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Không thể thêm tệp vào dự án.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Lấy từ dự án khác"
      okText={selectedIds.size > 0 ? `Thêm ${selectedIds.size} tệp` : 'Thêm tệp'}
      cancelText="Hủy"
      okButtonProps={{ disabled: selectedIds.size === 0, loading: isSaving }}
      onOk={() => void handleAdd()}
      onCancel={close}
      destroyOnHidden
    >
      {data.kind === 'loading' ? (
        <p className="project-asset-picker-message">Đang tải danh sách tệp…</p>
      ) : data.kind === 'error' ? (
        <p className="project-asset-picker-message" role="alert">
          Không tải được danh sách tệp từ máy chủ.
        </p>
      ) : data.groups.length === 0 ? (
        <p className="project-asset-picker-message">Các dự án khác chưa có tệp nào để lấy.</p>
      ) : (
        <div className="project-asset-picker">
          {data.groups.map(({ project, assets }) => (
            <section key={project.id} aria-label={project.name}>
              <h3 className="project-asset-group-title">
                {project.name} ({assets.length} tệp)
              </h3>
              <ul className="project-asset-list">
                {assets.map((asset) => (
                  <li key={asset.id}>
                    <Checkbox
                      className="project-asset-option"
                      checked={selectedIds.has(asset.id)}
                      onChange={(event) => toggle(asset.id, event.target.checked)}
                    >
                      <AssetThumbnail asset={asset} />
                      <span className="project-asset-name">{asset.filename}</span>
                      <span className="project-asset-meta">
                        {asset.kind === 'image'
                          ? 'Ảnh'
                          : formatMediaDuration(asset.durationSeconds)}
                      </span>
                    </Checkbox>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {saveError ? (
        <p className="project-asset-picker-message" role="alert">
          {saveError}
        </p>
      ) : null}
    </Modal>
  );
}
