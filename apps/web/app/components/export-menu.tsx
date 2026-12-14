import type { ProjectCanvas } from '@ag-go-video-editor/shared';
import { App, Button, Dropdown } from 'antd';
import { Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  checkProjectExport,
  getProjectExportPackage,
  projectExportLabels,
  startProjectDownload,
  type ProjectExportTarget,
} from '../lib/project-export-api';
import {
  canSavePackageDirectly,
  discardEmptyPackageFile,
  pickPackageFile,
  toPackageFileName,
  writeExportPackage,
  type PackageProgress,
} from '../lib/project-export-package';
import { ProjectPackageDialog } from './project-package-dialog';
import { ProjectRenderDialog } from './project-render-dialog';

const videoExportKey = 'mp4';

const exportDescriptions: Record<ProjectExportTarget, string> = {
  capcut: 'Gói ZIP mở bằng CapCut trên máy tính Windows',
  premiere: 'Gói ZIP kèm tệp XML, mở bằng File > Import trong Premiere Pro',
};

const exportTargets: ProjectExportTarget[] = ['capcut', 'premiere'];

const packageFileSuffixes: Record<ProjectExportTarget, string> = {
  capcut: '',
  premiere: '-Premiere',
};

interface PackageJob {
  target: ProjectExportTarget;
  fileName: string;
  progress: PackageProgress | null;
}

export function ExportMenu({
  projectId,
  projectName,
  hasClips,
  canvas,
  durationSeconds,
  onSave,
}: {
  projectId: string | null;
  projectName: string;
  hasClips: boolean;
  canvas: ProjectCanvas;
  durationSeconds: number;
  onSave: () => Promise<boolean>;
}) {
  const { message } = App.useApp();
  const [isPreparing, setIsPreparing] = useState(false);
  const [isVideoExportOpen, setIsVideoExportOpen] = useState(false);
  const [packageJob, setPackageJob] = useState<PackageJob | null>(null);
  const packageAbortRef = useRef<AbortController | null>(null);
  const isPackaging = packageJob !== null;

  // Đóng hoặc tải lại tab khi đang ghi sẽ làm hỏng gói nên trình duyệt hỏi lại trước.
  useEffect(() => {
    if (!isPackaging) {
      return;
    }

    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isPackaging]);

  // Trình duyệt tải media thẳng từ R2 và ghi ZIP xuống tệp người dùng chọn, không đi qua máy chủ.
  const savePackageToFile = async (id: string, target: ProjectExportTarget) => {
    let handle: FileSystemFileHandle | null;

    try {
      handle = await pickPackageFile(toPackageFileName(projectName, packageFileSuffixes[target]));
    } catch {
      void message.error('Không mở được hộp thoại lưu tệp.');
      return;
    }

    if (!handle) {
      return;
    }

    const controller = new AbortController();
    packageAbortRef.current = controller;
    setPackageJob({ target, fileName: handle.name, progress: null });

    try {
      if (!(await onSave())) {
        throw new Error('Cần lưu dự án xong trước khi xuất.');
      }

      const files = await getProjectExportPackage(id, target, controller.signal);
      await writeExportPackage(files, await handle.createWritable(), {
        signal: controller.signal,
        onProgress: (progress) => setPackageJob((job) => job && { ...job, progress }),
      });
      void message.success(`Đã lưu ${handle.name}.`);
    } catch (error) {
      await discardEmptyPackageFile(handle);

      if (!controller.signal.aborted) {
        void message.error(error instanceof Error ? error.message : 'Không xuất được dự án.');
      }
    } finally {
      packageAbortRef.current = null;
      setPackageJob(null);
    }
  };

  const exportProject = async (key: string) => {
    if (!projectId) {
      return;
    }

    // Video MP4 mở hộp thoại chọn độ phân giải trước; hộp thoại tự lưu rồi mới gửi yêu cầu dựng.
    if (key === videoExportKey) {
      setIsVideoExportOpen(true);
      return;
    }

    const target = key as ProjectExportTarget;

    // Phải mở hộp thoại lưu ngay trong lượt bấm, trước mọi bước chờ mạng.
    if (canSavePackageDirectly()) {
      void savePackageToFile(projectId, target);
      return;
    }

    setIsPreparing(true);

    try {
      // Máy chủ dựng gói từ bản đã lưu nên phải lưu xong thay đổi mới nhất trước.
      if (!(await onSave())) {
        void message.error('Cần lưu dự án xong trước khi xuất.');
        return;
      }

      await checkProjectExport(projectId, target);
      startProjectDownload(projectId, target);
    } catch (error) {
      void message.error(error instanceof Error ? error.message : 'Không xuất được dự án.');
    } finally {
      setIsPreparing(false);
    }
  };

  return (
    <>
      <Dropdown
        trigger={['click']}
        disabled={!projectId || !hasClips || isPreparing || isPackaging}
        placement="bottomRight"
        menu={{
          items: [
            {
              key: videoExportKey,
              label: (
                <span className="export-menu-item">
                  <strong>Video MP4</strong>
                  <span>Dựng cả timeline thành tệp video tải về máy</span>
                </span>
              ),
            },
            { type: 'divider' },
            ...exportTargets.map((target) => ({
              key: target,
              label: (
                <span className="export-menu-item">
                  <strong>{projectExportLabels[target]}</strong>
                  <span>{exportDescriptions[target]}</span>
                </span>
              ),
            })),
          ],
          onClick: ({ key }) => void exportProject(key),
        }}
      >
        <Button
          className="export-button"
          icon={<Upload size={16} />}
          loading={isPreparing}
          disabled={!projectId || !hasClips}
          title={hasClips ? 'Xuất bản dựng' : 'Thêm clip vào timeline để xuất'}
        >
          {isPreparing ? 'Đang chuẩn bị…' : 'Xuất'}
        </Button>
      </Dropdown>
      {isVideoExportOpen && projectId ? (
        <ProjectRenderDialog
          projectId={projectId}
          canvas={canvas}
          durationSeconds={durationSeconds}
          onSave={onSave}
          onClose={() => setIsVideoExportOpen(false)}
        />
      ) : null}
      {packageJob ? (
        <ProjectPackageDialog
          label={projectExportLabels[packageJob.target]}
          fileName={packageJob.fileName}
          progress={packageJob.progress}
          onCancel={() => packageAbortRef.current?.abort()}
        />
      ) : null}
    </>
  );
}
