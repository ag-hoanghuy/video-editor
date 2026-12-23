import { useDraggable } from '@dnd-kit/core';
import { Button } from 'antd';
import { CloudUpload, FolderInput, ImageIcon, LoaderCircle, Music, X } from 'lucide-react';
import type { ChangeEvent, RefObject } from 'react';
import { getMediaDndId, type EditorDragData } from '../lib/editor-dnd';
import {
  formatMediaDuration,
  formatMediaFileSize,
  mediaFileAccept,
  type LocalMediaItem,
  type LocalMediaStatus,
} from '../lib/local-media';

// 'audio': mục Âm thanh trên thanh công cụ, chỉ hiện tệp âm thanh.
export type MediaLibraryFilter = 'all' | 'audio';

interface MediaLibraryProps {
  filter: MediaLibraryFilter;
  mediaItems: LocalMediaItem[];
  activeMediaId: string | null;
  usedMediaIds: ReadonlySet<string>;
  libraryMessage: string | null;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onImport: (event: ChangeEvent<HTMLInputElement>) => void;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onPauseUpload: (id: string) => void;
  onResumeUpload: (id: string) => void;
  // Thiếu khi chưa mở xong dự án.
  onPickFromProjects?: () => void;
}

interface MediaStatusView {
  label: string;
  tone: LocalMediaStatus;
}

const mediaStatusLabels: Record<LocalMediaStatus, string> = {
  processing: 'Đang xử lý',
  ready: 'Sẵn sàng',
  error: 'Lỗi ảnh xem trước',
};

function isMediaDraggable(item: LocalMediaItem): boolean {
  if (item.status !== 'ready') {
    return false;
  }

  return item.kind === 'image' || (item.duration !== null && item.duration > 0);
}

function getMediaStatusView(item: LocalMediaItem): MediaStatusView {
  const { status, progress } = item.upload;

  switch (status) {
    case 'queued':
      return { label: 'Chờ tải lên', tone: 'processing' };
    case 'uploading':
      return { label: `Đang tải lên ${progress}%`, tone: 'processing' };
    case 'finalizing':
      return { label: 'Đang kiểm tra tệp', tone: 'processing' };
    case 'paused':
      return { label: `Đã dừng ở ${progress}%`, tone: 'processing' };
    case 'failed':
      return { label: 'Tải lên lỗi', tone: 'error' };
    case 'interrupted':
      return { label: 'Tải lên dở', tone: 'error' };
    case 'uploaded':
      return { label: mediaStatusLabels[item.status], tone: item.status };
  }
}

function MediaThumbnail({ item, isUsed }: { item: LocalMediaItem; isUsed: boolean }) {
  return (
    <div className="media-thumbnail">
      {item.thumbnailUrl ? (
        <div
          className="media-thumbnail-image"
          role="img"
          aria-label={`Ảnh xem trước của ${item.name}`}
          style={{ backgroundImage: `url(${item.thumbnailUrl})` }}
        />
      ) : (
        <div className="media-thumbnail-placeholder" aria-hidden="true">
          {item.status === 'processing' ? (
            <LoaderCircle className="processing-spinner" size={18} />
          ) : item.kind === 'audio' ? (
            <Music size={22} />
          ) : (
            <ImageIcon size={18} />
          )}
        </div>
      )}
      {isUsed ? <span className="media-used-badge">Đã thêm</span> : null}
      <span className="media-duration-badge">
        {item.kind === 'image' ? 'Ảnh' : formatMediaDuration(item.duration)}
      </span>
    </div>
  );
}

function MediaUploadControls({
  item,
  onPauseUpload,
  onResumeUpload,
}: {
  item: LocalMediaItem;
  onPauseUpload: (id: string) => void;
  onResumeUpload: (id: string) => void;
}) {
  const { status, progress } = item.upload;
  const isTransferring = status === 'queued' || status === 'uploading';
  const canResume = item.file !== null && (status === 'paused' || status === 'failed');

  if (!isTransferring && status !== 'finalizing' && !canResume) {
    return null;
  }

  return (
    <div className="media-upload-row">
      <div
        className="media-upload-progress"
        role="progressbar"
        aria-label={`Tiến độ tải lên ${item.name}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
      >
        <span style={{ width: `${progress}%` }} />
      </div>
      {isTransferring ? (
        <Button className="media-upload-action" size="small" onClick={() => onPauseUpload(item.id)}>
          Dừng
        </Button>
      ) : null}
      {canResume ? (
        <Button
          className="media-upload-action"
          size="small"
          onClick={() => onResumeUpload(item.id)}
        >
          {status === 'paused' ? 'Tiếp tục' : 'Thử lại'}
        </Button>
      ) : null}
    </div>
  );
}

function MediaLibraryItem({
  item,
  isActive,
  isUsed,
  onSelect,
  onRemove,
  onPauseUpload,
  onResumeUpload,
}: {
  item: LocalMediaItem;
  isActive: boolean;
  isUsed: boolean;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onPauseUpload: (id: string) => void;
  onResumeUpload: (id: string) => void;
}) {
  const canDrag = isMediaDraggable(item);
  const dragData = { type: 'media', mediaId: item.id } satisfies EditorDragData;
  const { attributes, isDragging, listeners, setNodeRef } = useDraggable({
    id: getMediaDndId(item.id),
    data: dragData,
    disabled: !canDrag,
  });
  const statusView = getMediaStatusView(item);
  const message = item.upload.errorMessage ?? item.errorMessage;

  return (
    <li
      ref={setNodeRef}
      className={`media-item${isActive ? ' media-item-active' : ''}${
        canDrag ? ' media-item-draggable' : ''
      }${isDragging ? ' media-item-dragging' : ''}`}
    >
      <button
        className="media-item-select"
        type="button"
        title={`${item.name} · ${formatMediaFileSize(item.size)}`}
        onClick={() => onSelect(item.id)}
        {...attributes}
        {...listeners}
      >
        <MediaThumbnail item={item} isUsed={isUsed} />
        <span className="media-item-details">
          <strong>{item.name}</strong>
          <span className={`media-item-status media-item-status-${statusView.tone}`}>
            {statusView.label}
          </span>
          {message ? <small>{message}</small> : null}
        </span>
      </button>
      <MediaUploadControls
        item={item}
        onPauseUpload={onPauseUpload}
        onResumeUpload={onResumeUpload}
      />
      <Button
        className="media-remove-button"
        type="text"
        size="small"
        icon={<X size={14} />}
        aria-label={`Gỡ ${item.name} khỏi dự án`}
        title="Gỡ khỏi thư viện dự án"
        onClick={() => onRemove(item.id)}
      />
    </li>
  );
}

export function MediaLibrary({
  filter,
  mediaItems,
  activeMediaId,
  usedMediaIds,
  libraryMessage,
  fileInputRef,
  onImport,
  onSelect,
  onRemove,
  onPauseUpload,
  onResumeUpload,
  onPickFromProjects,
}: MediaLibraryProps) {
  const isAudioFilter = filter === 'audio';
  const visibleItems = isAudioFilter
    ? mediaItems.filter((item) => item.kind === 'audio')
    : mediaItems;
  const title = isAudioFilter ? 'Âm thanh' : 'Phương tiện';
  const hint = isAudioFilter
    ? visibleItems.length > 0
      ? 'Bấm để chèn nhạc tại playhead hoặc kéo xuống dòng thời gian: nhạc nằm trên track âm thanh dưới track chính.'
      : 'Dự án này chưa có âm thanh. Tải MP3/WAV/M4A/AAC lên hoặc lấy từ dự án khác.'
    : visibleItems.length > 0
      ? 'Bấm vào tệp để chèn tại playhead, hoặc kéo xuống dòng thời gian.'
      : 'Dự án này chưa có tệp. Tải video MP4/MOV, ảnh JPG/PNG/WebP hoặc âm thanh MP3/WAV/M4A/AAC lên, hoặc lấy từ dự án khác.';

  return (
    <aside className="media-library" aria-label={`Thư viện ${title.toLowerCase()}`}>
      <div className="panel-heading">
        <h1>{title}</h1>
        <span className="media-count">{visibleItems.length}</span>
      </div>

      <input
        ref={fileInputRef}
        className="visually-hidden"
        type="file"
        accept={mediaFileAccept}
        multiple
        onChange={onImport}
      />

      <Button
        className="pick-project-assets-button"
        block
        icon={<FolderInput size={14} />}
        disabled={!onPickFromProjects}
        onClick={onPickFromProjects}
      >
        Lấy từ dự án khác
      </Button>

      {libraryMessage ? (
        <p className="import-message" role="status">
          {libraryMessage}
        </p>
      ) : null}

      <ul className="media-list">
        <li>
          <button
            className="import-media-button"
            type="button"
            onClick={() => fileInputRef.current?.click()}
          >
            <CloudUpload size={22} aria-hidden="true" />
            <strong>Tải lên</strong>
            <span>{isAudioFilter ? 'MP3, WAV, M4A hoặc AAC' : 'Video, ảnh hoặc âm thanh'}</span>
          </button>
        </li>
        {visibleItems.map((item) => (
          <MediaLibraryItem
            key={item.id}
            item={item}
            isActive={item.id === activeMediaId}
            isUsed={usedMediaIds.has(item.id)}
            onSelect={onSelect}
            onRemove={onRemove}
            onPauseUpload={onPauseUpload}
            onResumeUpload={onResumeUpload}
          />
        ))}
      </ul>

      <p className="media-library-hint">{hint}</p>
    </aside>
  );
}
