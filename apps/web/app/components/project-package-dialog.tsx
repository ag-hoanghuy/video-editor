import { Button, Modal, Progress } from 'antd';
import { formatMediaFileSize } from '../lib/local-media';
import type { PackageProgress } from '../lib/project-export-package';

function getStatusText(progress: PackageProgress | null): string {
  if (!progress) {
    return 'Đang chuẩn bị gói…';
  }

  if (progress.mediaCount === 0) {
    return 'Đang ghi gói…';
  }

  return `Đang tải media ${progress.mediaIndex}/${progress.mediaCount} · ${formatMediaFileSize(
    progress.writtenBytes,
  )} / ${formatMediaFileSize(progress.totalBytes)}`;
}

export function ProjectPackageDialog({
  label,
  fileName,
  progress,
  onCancel,
}: {
  label: string;
  fileName: string;
  progress: PackageProgress | null;
  onCancel: () => void;
}) {
  const percent =
    progress && progress.totalBytes > 0
      ? Math.floor((progress.writtenBytes / progress.totalBytes) * 100)
      : 0;

  return (
    <Modal
      open
      title={`Xuất gói ${label}`}
      width={440}
      centered
      closable={false}
      maskClosable={false}
      keyboard={false}
      footer={<Button onClick={onCancel}>Hủy xuất</Button>}
    >
      <div className="project-render">
        <span className="project-render-meta">{fileName}</span>
        <span className="project-render-status">
          {getStatusText(progress)}
          {progress ? ` ${percent}%` : ''}
        </span>
        <Progress percent={percent} showInfo={false} status="active" />
        <span className="project-render-note">Giữ tab này mở đến khi xuất xong.</span>
      </div>
    </Modal>
  );
}
