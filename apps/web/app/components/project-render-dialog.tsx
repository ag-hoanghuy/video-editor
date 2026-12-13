import type {
  ProjectCanvas,
  ProjectRenderResolution,
  ProjectRenderResponse,
} from '@ag-go-video-editor/shared';
import { App, Button, Modal, Progress, Radio } from 'antd';
import { useEffect, useState } from 'react';
import { getRenderOutputOptions } from '../lib/canvas';
import { formatMediaDuration, formatMediaFileSize } from '../lib/local-media';
import {
  discardProjectRender,
  getProjectRender,
  isProjectRenderActive,
  startProjectRender,
  startProjectRenderDownload,
} from '../lib/project-render-api';

const pollIntervalMs = 1000;
// Rớt mạng thoáng qua thì thử lại; lỗi liên tiếp quá số này mới báo hỏng.
const maximumPollFailures = 5;
const renderFps = 30;

function getStatusText(render: ProjectRenderResponse): string {
  switch (render.status) {
    case 'queued':
      return `Đang chờ tới lượt (thứ ${render.queuePosition ?? 1})…`;
    case 'preparing':
      return 'Đang tải tệp gốc…';
    case 'rendering':
      return 'Đang dựng video…';
    case 'completed':
      return `Đã xuất xong${render.sizeBytes === null ? '' : ` (${formatMediaFileSize(render.sizeBytes)})`}`;
    case 'cancelled':
      return 'Lượt xuất đã dừng. Hãy xuất lại.';
    case 'failed':
      return render.error ?? 'Xuất video thất bại. Thử xuất lại.';
  }
}

function RenderSettings({
  canvas,
  durationSeconds,
  resolution,
  onResolutionChange,
}: {
  canvas: ProjectCanvas;
  durationSeconds: number;
  resolution: ProjectRenderResolution;
  onResolutionChange: (resolution: ProjectRenderResolution) => void;
}) {
  const options = getRenderOutputOptions(canvas);

  return (
    <div className="project-render">
      <span className="project-render-label">Độ phân giải</span>
      <Radio.Group
        className="project-render-options"
        value={resolution}
        onChange={(event) => onResolutionChange(event.target.value as ProjectRenderResolution)}
      >
        {options.map((option, index) => (
          <Radio key={option.resolution} value={option.resolution}>
            <strong>{option.label}</strong>
            <span className="project-render-option-size">
              {option.width} × {option.height}
              {index > 0 ? ' · nhanh hơn' : ''}
            </span>
          </Radio>
        ))}
      </Radio.Group>
      <span className="project-render-meta">
        {renderFps} fps · {formatMediaDuration(durationSeconds)}
      </span>
    </div>
  );
}

function RenderProgress({
  render,
  isActive,
  isLost,
  pollError,
}: {
  render: ProjectRenderResponse;
  isActive: boolean;
  isLost: boolean;
  pollError: string | null;
}) {
  const percent = Math.floor(render.progress * 100);
  const isFailed = isLost || render.status === 'failed' || render.status === 'cancelled';
  const statusText = isLost ? (pollError ?? 'Mất kết nối tới máy chủ.') : getStatusText(render);

  return (
    <div className="project-render">
      <span className="project-render-meta">
        {render.width} × {render.height} · {render.fps} fps ·{' '}
        {formatMediaDuration(render.durationSeconds)}
      </span>
      <span className={isFailed ? 'project-render-status is-error' : 'project-render-status'}>
        {statusText}
        {isActive && render.status !== 'queued' ? ` ${percent}%` : ''}
      </span>
      <Progress
        percent={percent}
        showInfo={false}
        status={isFailed ? 'exception' : render.status === 'completed' ? 'success' : 'active'}
      />
      {isActive && pollError ? (
        <span className="project-render-note">Mất kết nối tạm thời, đang thử lại…</span>
      ) : null}
      {render.status === 'queued' ? (
        <span className="project-render-note">
          Máy chủ dựng lần lượt từng video; giữ hộp thoại này mở để không mất lượt.
        </span>
      ) : null}
    </div>
  );
}

export function ProjectRenderDialog({
  projectId,
  canvas,
  durationSeconds,
  onSave,
  onClose,
}: {
  projectId: string;
  canvas: ProjectCanvas;
  durationSeconds: number;
  onSave: () => Promise<boolean>;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const [resolution, setResolution] = useState<ProjectRenderResolution>(
    () => getRenderOutputOptions(canvas)[0]?.resolution ?? 1080,
  );
  const [isStarting, setIsStarting] = useState(false);
  const [render, setRender] = useState<ProjectRenderResponse | null>(null);
  const [pollFailures, setPollFailures] = useState(0);
  const [pollError, setPollError] = useState<string | null>(null);
  const isLost = pollFailures >= maximumPollFailures;
  const isActive = render !== null && isProjectRenderActive(render) && !isLost;
  const renderId = render?.id ?? null;

  useEffect(() => {
    if (!isActive || !renderId) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      getProjectRender(renderId, controller.signal)
        .then((next) => {
          setRender(next);
          setPollFailures(0);
          setPollError(null);
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) {
            setPollError(error instanceof Error ? error.message : 'Mất kết nối tới máy chủ.');
            setPollFailures((failures) => failures + 1);
          }
        });
    }, pollIntervalMs);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isActive, renderId, render, pollFailures]);

  // Đóng tab khi đang mở hộp thoại: báo máy chủ dừng/xóa tệp ngay thay vì chờ tự hủy.
  useEffect(() => {
    if (!renderId) {
      return;
    }

    const discard = () => discardProjectRender(renderId);
    window.addEventListener('pagehide', discard);
    return () => window.removeEventListener('pagehide', discard);
  }, [renderId]);

  const start = async () => {
    setIsStarting(true);

    try {
      // Máy chủ dựng từ bản đã lưu nên phải lưu xong thay đổi mới nhất trước.
      if (!(await onSave())) {
        void message.error('Cần lưu dự án xong trước khi xuất.');
        return;
      }

      setRender(await startProjectRender(projectId, resolution));
    } catch (error) {
      void message.error(error instanceof Error ? error.message : 'Không bắt đầu xuất video được.');
    } finally {
      setIsStarting(false);
    }
  };

  const close = () => {
    if (renderId) {
      discardProjectRender(renderId);
    }

    onClose();
  };

  const footer = !render ? (
    <>
      <Button onClick={close} disabled={isStarting}>
        Hủy
      </Button>
      <Button type="primary" loading={isStarting} onClick={() => void start()}>
        Bắt đầu xuất
      </Button>
    </>
  ) : isActive ? (
    <Button onClick={close}>Hủy xuất</Button>
  ) : render.status === 'completed' && !isLost ? (
    <Button
      type="primary"
      onClick={() => {
        startProjectRenderDownload(render.id);
        // Đóng bằng close() sẽ xóa tệp trước khi trình duyệt kịp tải.
        onClose();
      }}
    >
      Tải về
    </Button>
  ) : (
    <Button onClick={close}>Đóng</Button>
  );

  return (
    <Modal
      open
      title="Xuất video MP4"
      width={440}
      centered
      closable={!isActive && !isStarting}
      maskClosable={false}
      keyboard={!isActive && !isStarting}
      onCancel={close}
      footer={footer}
    >
      {render ? (
        <RenderProgress render={render} isActive={isActive} isLost={isLost} pollError={pollError} />
      ) : (
        <RenderSettings
          canvas={canvas}
          durationSeconds={durationSeconds}
          resolution={resolution}
          onResolutionChange={setResolution}
        />
      )}
    </Modal>
  );
}
