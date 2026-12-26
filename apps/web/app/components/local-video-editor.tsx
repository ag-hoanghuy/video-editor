'use client';

import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
} from '@dnd-kit/core';
import { Button, Tooltip } from 'antd';
import {
  Blend,
  Clapperboard,
  LoaderCircle,
  Minimize2,
  MonitorPlay,
  Music,
  Redo2,
  Type,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import type { ChangeEvent, CSSProperties, MouseEvent as ReactMouseEvent, RefObject } from 'react';
import { useEffect, useEffectEvent, useMemo, useReducer, useRef, useState } from 'react';
import { CanvasRatioMenu } from './canvas-ratio-menu';
import { EditorDragOverlay } from './editor-drag-overlay';
import { EditorTimeline, type TimelineZoomRequest } from './editor-timeline';
import { ExportMenu } from './export-menu';
import { MediaLibrary } from './media-library';
import { PanelResizer } from './panel-resizer';
import { ProjectAssetPicker } from './project-asset-picker';
import { PreviewSelection } from './preview-selection';
import { PreviewTextEditor } from './preview-text-editor';
import { ProjectMenu, ProjectSaveStatus } from './project-menu';
import { PropertiesPanel, TextPanel, type ClipChanges } from './properties-panel';
import { TimelineLayers } from './timeline-layers';
import { TransitionPanel, TransitionProperties } from './transition-panel';
import {
  getTransitionLayerStyle,
  TransitionCompanionLayer,
  useTransitionCompanionSync,
} from './transition-companion-layer';
import {
  defaultTransitionDuration,
  type AssetResponse,
  type ProjectCanvas,
  type ProjectTransitionType,
} from '@ag-go-video-editor/shared';
import { useEditorLayout } from '../hooks/use-editor-layout';
import { useFilmstripFrameManager } from '../hooks/use-filmstrip-frame-manager';
import { useMediaUploads } from '../hooks/use-media-uploads';
import { useProjectPersistence } from '../hooks/use-project-persistence';
import { useThrottledValue } from '../hooks/use-throttled-value';
import { useVideoLoading } from '../hooks/use-video-loading';
import {
  useLocalVideoPreview,
  type LocalVideoPreviewTarget,
  type PreviewControlMode,
  type PreviewPlayerIndex,
} from '../hooks/use-local-video-preview';
import { listAssets, removeProjectAsset } from '../lib/assets-api';
import { readEditorDragData, type EditorDragData } from '../lib/editor-dnd';
import {
  createLibraryMediaItem,
  createLocalVideoThumbnail,
  getLocalMediaErrorMessage,
  getMediaContentType,
  getMediaKind,
  isAbortError,
  readLocalImageSize,
  readLocalVideoMetadata,
  type LocalMediaItem,
} from '../lib/local-media';
import {
  defaultCanvasBackground,
  defaultProjectCanvas,
  fitCanvasInto,
  getOriginalCanvas,
} from '../lib/canvas';
import { libraryWidthRange, timelineHeightRange } from '../lib/editor-layout';
import { useTextFonts } from '../lib/text-fonts';
import {
  getTransitionPreviewState,
  type TransitionCompanion,
  type TransitionPreviewState,
} from '../lib/timeline-transitions';
import { getMediaInsertion } from '../lib/timeline-drop';
import { readTimelineZoom, writeTimelineZoom } from '../lib/timeline-zoom-storage';
import {
  clampTimelineTime,
  getTimelineClipDuration,
  getTimelinePositionAtTime,
  timelineComparisonEpsilon,
  type TimelineClip,
  type TimelineClipTransform,
  type TimelineClipTransition,
  type TimelineTrimEdge,
} from '../lib/timeline';
import {
  findTextClipAt,
  getClipTransform,
  getLayerOpacity,
  getLayerTransformStyle,
  getMediaLayerBox,
  measureTextLayerBox,
} from '../lib/timeline-layers';
import {
  addTimelineClip,
  applyTimelineTransitionToAll,
  createTextClip,
  createTimelineClip,
  deleteTimelineTrackClip,
  findTimelineClip,
  finishTimelineTrim,
  getAllTimelineClips,
  getMainTrackPlaybackSegments,
  getTimelineClipEnd,
  getTimelineCutTarget,
  getTimelineTracksDuration,
  getTimelineTransitionJoints,
  moveTimelineClip,
  removeTimelineClipSide,
  setTimelineClipSpeed,
  setTimelineTransition,
  splitTimelineTrackClip,
  toggleTimelineTrackMute,
  trimTimelineTrackClip,
  updateTimelineClip,
  type TimelineCutSide,
  type TimelineDropTarget,
  type TimelineTrack,
  type TimelineTransitionJoint,
} from '../lib/timeline-tracks';
import {
  beginTimelineTrimTransaction,
  cancelTimelineTrimTransaction,
  clearTimelineHistory,
  commitTimelineEdit,
  commitTimelineTrimTransaction,
  createTimelineHistoryState,
  redoTimelineEdit,
  setTimelineHistorySelection,
  undoTimelineEdit,
  updateTimelineTrimTransaction,
  type TimelineHistoryState,
} from '../lib/timeline-history';

interface EditorState {
  mediaItems: LocalMediaItem[];
  activeMediaId: string | null;
  timelineHistory: TimelineHistoryState;
}

type MediaItemChanges = Partial<
  Pick<
    LocalMediaItem,
    | 'duration'
    | 'width'
    | 'height'
    | 'thumbnailUrl'
    | 'status'
    | 'errorMessage'
    | 'assetId'
    | 'upload'
    | 'objectUrl'
    | 'proxyStatus'
  >
>;

type EditorAction =
  | { type: 'add-media'; items: LocalMediaItem[] }
  | { type: 'update-media'; id: string; changes: MediaItemChanges }
  | { type: 'select-media'; id: string }
  | { type: 'remove-media'; id: string }
  | { type: 'remove-upload-placeholder'; id: string }
  | {
      type: 'add-timeline-clip';
      clip: TimelineClip;
      target: TimelineDropTarget;
      newTrackId: string;
    }
  | { type: 'move-timeline-clip'; clipId: string; target: TimelineDropTarget; newTrackId: string }
  | { type: 'select-timeline-clip'; clip: TimelineClip }
  | { type: 'clear-timeline-selection' }
  | {
      type: 'trim-timeline-clip';
      clipId: string;
      edge: TimelineTrimEdge;
      requestedSourceTime: number;
      mediaDuration: number;
    }
  | {
      type: 'split-timeline-clip';
      clipId: string;
      sourceTime: number;
      leftClipId: string;
      rightClipId: string;
    }
  | {
      type: 'remove-timeline-clip-side';
      clipId: string;
      side: TimelineCutSide;
      sourceTime: number;
    }
  | { type: 'delete-timeline-clip'; clipId: string }
  | { type: 'toggle-track-mute'; trackId: string }
  | {
      type: 'set-timeline-transition';
      leftClipId: string;
      transition: TimelineClipTransition | null;
      transient: boolean;
    }
  | { type: 'apply-transition-to-all'; transition: TimelineClipTransition }
  | { type: 'update-timeline-clip'; clipId: string; changes: ClipChanges; transient: boolean }
  | { type: 'begin-timeline-trim'; clipId: string }
  | { type: 'commit-timeline-trim' }
  | { type: 'cancel-timeline-trim' }
  | { type: 'load-timeline'; tracks: TimelineTrack[] }
  | { type: 'undo-timeline-edit' }
  | { type: 'redo-timeline-edit' };

// Máy chủ tạo proxy chạy nền; hỏi lại định kỳ để đổi sang proxy khi xong mà không cần nạp lại trang.
const previewProxyPollIntervalMs = 10_000;
// Khi kéo mép cắt, xem trước chỉ tua theo nhịp này thay vì mỗi lần chuột di chuyển.
const trimPreviewSeekIntervalMs = 150;
// URL ký xem media hết hạn sau 6 giờ (R2_PLAYBACK_URL_TTL_SECONDS); làm mới sớm để mở editor lâu không bị lỗi.
const mediaUrlRefreshIntervalMs = 2 * 60 * 60 * 1000;
const previewLoadingDelayMs = 300;

// Chưa đọc được frame rate từ media nên bước khung hình bằng phím mũi tên lấy theo 30 fps.
const keyboardFrameStepSeconds = 1 / 30;

const unplayableMovMessage =
  'Trình duyệt không phát được video MOV này (có thể do mã hóa HEVC). Tệp vẫn được tải lên.';

interface ManagedMediaResource {
  objectUrl: string;
  thumbnailUrl: string | null;
  abortController: AbortController;
}

interface PreviewSelectionTarget {
  clip: TimelineClip;
  media: LocalMediaItem | null;
}

interface PreviewWorkspaceProps {
  activePlayerIndex: PreviewPlayerIndex;
  canvas: ProjectCanvas;
  background: string;
  originalCanvas: ProjectCanvas | null;
  firstPlayerRef: RefObject<HTMLVideoElement | null>;
  isPlaying: boolean;
  isTimelineGap: boolean;
  isTimelineMode: boolean;
  mainTransform: TimelineClipTransform | null;
  media: LocalMediaItem | null;
  mediaItems: LocalMediaItem[];
  playbackError: string | null;
  secondPlayerRef: RefObject<HTMLVideoElement | null>;
  selection: PreviewSelectionTarget | null;
  stageRef: RefObject<HTMLDivElement | null>;
  target: LocalVideoPreviewTarget | null;
  timelineTime: number;
  tracks: TimelineTrack[];
  transition: TransitionPreviewState;
  onCanvasChange: (canvas: ProjectCanvas) => void;
  onBackgroundChange: (background: string) => void;
  onTransformStart: () => void;
  onTransformChange: (change: { x: number; y: number; scaleFactor: number }) => void;
  onTransformEnd: () => void;
  onTransformCancel: () => void;
  onClearSelection: () => void;
  editingTextClipId: string | null;
  onSelectClip: (clip: TimelineClip) => void;
  onTextEditStart: (clip: TimelineClip) => void;
  onTextEditChange: (content: string) => void;
  onTextEditFinish: (content: string) => void;
}

interface TextPress {
  clip: TimelineClip;
  timeStamp: number;
  clientX: number;
  clientY: number;
}

const doublePressMs = 600;
const doublePressPixels = 6;
// Chừa lề quanh khung để tay nắm của khung chọn không bị cắt ở mép vùng xem trước.
const previewFrameMargin = 12;

function useElementSize(element: HTMLElement | null): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    if (!element || typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
      }
    });

    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  return size;
}

const initialEditorState: EditorState = {
  mediaItems: [],
  activeMediaId: null,
  timelineHistory: createTimelineHistoryState(),
};

function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case 'add-media':
      return {
        ...state,
        mediaItems: [...state.mediaItems, ...action.items],
        activeMediaId: state.activeMediaId ?? action.items[0]?.id ?? null,
      };
    case 'update-media':
      return {
        ...state,
        mediaItems: state.mediaItems.map((item) =>
          item.id === action.id ? { ...item, ...action.changes } : item,
        ),
      };
    case 'select-media':
      return state.mediaItems.some((item) => item.id === action.id)
        ? { ...state, activeMediaId: action.id }
        : state;
    case 'remove-media': {
      const removedIndex = state.mediaItems.findIndex((item) => item.id === action.id);

      if (removedIndex === -1) {
        return state;
      }

      const mediaItems = state.mediaItems.filter((item) => item.id !== action.id);
      const activeMediaId =
        state.activeMediaId === action.id
          ? (mediaItems[Math.min(removedIndex, mediaItems.length - 1)]?.id ?? null)
          : state.activeMediaId;

      return {
        ...state,
        mediaItems,
        activeMediaId,
        timelineHistory: clearTimelineHistory(state.timelineHistory),
      };
    }
    case 'remove-upload-placeholder':
      // Mục tải dở từ máy chủ chưa từng lên timeline nên không cần xóa lịch sử undo.
      return {
        ...state,
        mediaItems: state.mediaItems.filter((item) => item.id !== action.id),
        activeMediaId: state.activeMediaId === action.id ? null : state.activeMediaId,
      };
    case 'add-timeline-clip':
      return {
        ...state,
        timelineHistory: commitTimelineEdit(state.timelineHistory, {
          tracks: addTimelineClip(
            state.timelineHistory.present.tracks,
            action.clip,
            action.target,
            action.newTrackId,
          ),
          selectedClipId: action.clip.id,
        }),
        activeMediaId: action.clip.mediaId,
      };
    case 'move-timeline-clip': {
      const tracks = moveTimelineClip(
        state.timelineHistory.present.tracks,
        action.clipId,
        action.target,
        action.newTrackId,
      );

      return tracks
        ? {
            ...state,
            timelineHistory: commitTimelineEdit(state.timelineHistory, {
              tracks,
              selectedClipId: action.clipId,
            }),
          }
        : state;
    }
    case 'select-timeline-clip':
      return findTimelineClip(state.timelineHistory.present.tracks, action.clip.id)
        ? {
            ...state,
            timelineHistory: setTimelineHistorySelection(state.timelineHistory, action.clip.id),
            activeMediaId: action.clip.mediaId,
          }
        : state;
    case 'clear-timeline-selection':
      return {
        ...state,
        timelineHistory: setTimelineHistorySelection(state.timelineHistory, null),
      };
    case 'trim-timeline-clip': {
      // Luôn tính từ lúc bắt đầu kéo: nới mép trái ảnh/chữ dời đoạn nguồn nên không cộng dồn được.
      const { tracks } =
        state.timelineHistory.trimTransactionStart ?? state.timelineHistory.present;
      const location = findTimelineClip(tracks, action.clipId);

      if (!location) {
        return state;
      }

      return {
        ...state,
        timelineHistory: updateTimelineTrimTransaction(state.timelineHistory, {
          tracks: trimTimelineTrackClip(
            tracks,
            action.clipId,
            action.edge,
            action.requestedSourceTime,
            action.mediaDuration,
          ),
          selectedClipId: action.clipId,
        }),
        activeMediaId: location.clip.mediaId,
      };
    }
    case 'split-timeline-clip': {
      const location = findTimelineClip(state.timelineHistory.present.tracks, action.clipId);
      const tracks = splitTimelineTrackClip(
        state.timelineHistory.present.tracks,
        action.clipId,
        action.sourceTime,
        action.leftClipId,
        action.rightClipId,
      );

      if (!location || !tracks) {
        return state;
      }

      return {
        ...state,
        timelineHistory: commitTimelineEdit(state.timelineHistory, {
          tracks,
          selectedClipId: action.rightClipId,
        }),
        activeMediaId: location.clip.mediaId,
      };
    }
    case 'remove-timeline-clip-side': {
      const tracks = removeTimelineClipSide(
        state.timelineHistory.present.tracks,
        action.clipId,
        action.side,
        action.sourceTime,
      );
      const location = tracks ? findTimelineClip(tracks, action.clipId) : null;

      if (!tracks || !location) {
        return state;
      }

      return {
        ...state,
        timelineHistory: commitTimelineEdit(state.timelineHistory, {
          tracks,
          selectedClipId: action.clipId,
        }),
        activeMediaId: location.clip.mediaId,
      };
    }
    case 'delete-timeline-clip': {
      const present = state.timelineHistory.present;
      const location = findTimelineClip(present.tracks, action.clipId);

      if (!location) {
        return state;
      }

      const tracks = deleteTimelineTrackClip(present.tracks, action.clipId);
      const remainingClips = tracks.find((track) => track.id === location.track.id)?.clips ?? [];
      const selectedClip =
        present.selectedClipId === action.clipId
          ? (remainingClips[Math.min(location.clipIndex, remainingClips.length - 1)] ?? null)
          : (findTimelineClip(tracks, present.selectedClipId ?? '')?.clip ?? null);

      return {
        ...state,
        timelineHistory: commitTimelineEdit(state.timelineHistory, {
          tracks,
          selectedClipId: selectedClip?.id ?? null,
        }),
        activeMediaId: selectedClip?.mediaId ?? state.activeMediaId,
      };
    }
    case 'update-timeline-clip': {
      const { speed, ...changes } = action.changes;
      const history = state.timelineHistory;
      // Kéo thanh tốc độ luôn tính từ lúc bắt đầu kéo, để clip phía sau không bị đẩy dồn qua từng bước.
      const speedBase =
        action.transient && history.trimTransactionStart
          ? history.trimTransactionStart.tracks
          : history.present.tracks;
      const snapshot = {
        ...history.present,
        tracks:
          speed === undefined
            ? updateTimelineClip(history.present.tracks, action.clipId, changes)
            : setTimelineClipSpeed(speedBase, action.clipId, speed),
      };

      // Đang kéo (khung chọn hoặc thanh trượt) thì cập nhật trong giao dịch, thả ra mới ghi lịch sử.
      return {
        ...state,
        timelineHistory: action.transient
          ? updateTimelineTrimTransaction(state.timelineHistory, snapshot)
          : commitTimelineEdit(state.timelineHistory, snapshot),
      };
    }
    case 'set-timeline-transition': {
      const snapshot = {
        ...state.timelineHistory.present,
        tracks: setTimelineTransition(
          state.timelineHistory.present.tracks,
          action.leftClipId,
          action.transition,
        ),
      };

      return {
        ...state,
        timelineHistory: action.transient
          ? updateTimelineTrimTransaction(state.timelineHistory, snapshot)
          : commitTimelineEdit(state.timelineHistory, snapshot),
      };
    }
    case 'apply-transition-to-all':
      return {
        ...state,
        timelineHistory: commitTimelineEdit(state.timelineHistory, {
          ...state.timelineHistory.present,
          tracks: applyTimelineTransitionToAll(
            state.timelineHistory.present.tracks,
            action.transition,
          ),
        }),
      };
    case 'toggle-track-mute':
      return {
        ...state,
        timelineHistory: commitTimelineEdit(state.timelineHistory, {
          ...state.timelineHistory.present,
          tracks: toggleTimelineTrackMute(state.timelineHistory.present.tracks, action.trackId),
        }),
      };
    case 'begin-timeline-trim': {
      const location = findTimelineClip(state.timelineHistory.present.tracks, action.clipId);

      return location
        ? {
            ...state,
            timelineHistory: beginTimelineTrimTransaction(state.timelineHistory, location.clip.id),
            activeMediaId: location.clip.mediaId,
          }
        : state;
    }
    case 'commit-timeline-trim': {
      const present = state.timelineHistory.present;
      // Kéo mép trái trên track chính chỉ dồn clip khi thả chuột.
      const finishedTrim = updateTimelineTrimTransaction(state.timelineHistory, {
        ...present,
        tracks: finishTimelineTrim(present.tracks),
      });

      return {
        ...state,
        timelineHistory: commitTimelineTrimTransaction(finishedTrim),
      };
    }
    case 'cancel-timeline-trim':
      return {
        ...state,
        timelineHistory: cancelTimelineTrimTransaction(state.timelineHistory),
      };
    case 'load-timeline':
      // Mở dự án là điểm bắt đầu mới: không cho hoàn tác về timeline trước khi mở.
      return {
        ...state,
        timelineHistory: createTimelineHistoryState({
          tracks: action.tracks,
          selectedClipId: null,
        }),
      };
    case 'undo-timeline-edit': {
      const timelineHistory = undoTimelineEdit(state.timelineHistory);
      const selectedClip = findTimelineClip(
        timelineHistory.present.tracks,
        timelineHistory.present.selectedClipId ?? '',
      )?.clip;

      return {
        ...state,
        timelineHistory,
        activeMediaId: selectedClip?.mediaId ?? state.activeMediaId,
      };
    }
    case 'redo-timeline-edit': {
      const timelineHistory = redoTimelineEdit(state.timelineHistory);
      const selectedClip = findTimelineClip(
        timelineHistory.present.tracks,
        timelineHistory.present.selectedClipId ?? '',
      )?.clip;

      return {
        ...state,
        timelineHistory,
        activeMediaId: selectedClip?.mediaId ?? state.activeMediaId,
      };
    }
  }
}

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  return (
    target.matches('input, textarea, select') ||
    target.isContentEditable ||
    target.closest('[contenteditable="true"]') !== null
  );
}

// Đang mở hộp thoại thì phím tắt không được sửa timeline nằm phía sau.
function isModalOpen(): boolean {
  return document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
}

type LeftPanel = 'media' | 'audio' | 'text' | 'transition';

interface ToolRailItem {
  panel: LeftPanel;
  label: string;
  icon: LucideIcon;
}

const toolRailItems: ToolRailItem[] = [
  { panel: 'media', label: 'Phương tiện', icon: Clapperboard },
  { panel: 'audio', label: 'Âm thanh', icon: Music },
  { panel: 'text', label: 'Văn bản', icon: Type },
  { panel: 'transition', label: 'Chuyển cảnh', icon: Blend },
];

function ToolRail({
  activePanel,
  onSelectPanel,
}: {
  activePanel: LeftPanel;
  onSelectPanel: (panel: LeftPanel) => void;
}) {
  return (
    <nav className="tool-rail" aria-label="Công cụ chỉnh sửa">
      <span className="editor-logo" title="AG Go – Trình chỉnh sửa video">
        AG
      </span>
      {toolRailItems.map(({ panel, label, icon: Icon }) => (
        <button
          key={label}
          className={`tool-rail-item${panel === activePanel ? ' tool-rail-item-active' : ''}`}
          type="button"
          aria-current={panel === activePanel ? 'page' : undefined}
          onClick={() => onSelectPanel(panel)}
        >
          <Icon size={20} aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

function PreviewWorkspace({
  activePlayerIndex,
  canvas,
  background,
  originalCanvas,
  firstPlayerRef,
  isPlaying,
  isTimelineGap,
  isTimelineMode,
  mainTransform,
  media,
  mediaItems,
  playbackError,
  secondPlayerRef,
  selection,
  stageRef,
  target,
  timelineTime,
  tracks,
  transition,
  onCanvasChange,
  onBackgroundChange,
  onTransformStart,
  onTransformChange,
  onTransformEnd,
  onTransformCancel,
  onClearSelection,
  editingTextClipId,
  onSelectClip,
  onTextEditStart,
  onTextEditChange,
  onTextEditFinish,
}: PreviewWorkspaceProps) {
  const [stageElement, setStageElement] = useState<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const lastTextPressRef = useRef<TextPress | null>(null);
  const stageSize = useElementSize(stageElement);
  // Đo lại khung chọn chữ khi font của chữ đang chọn nạp xong.
  useTextFonts([selection?.clip.text?.font]);
  // Dòng thời gian xem trong khung đúng tỉ lệ dự án; thư viện thì dùng cả vùng xem trước.
  const frame = isTimelineMode
    ? fitCanvasInto(
        canvas,
        stageSize.width - previewFrameMargin * 2,
        stageSize.height - previewFrameMargin * 2,
      )
    : stageSize;
  const mainStyle =
    isTimelineMode && mainTransform && frame.width > 0
      ? {
          transform: getLayerTransformStyle(mainTransform, frame),
          opacity: getLayerOpacity(mainTransform),
        }
      : undefined;
  const selectionTransform = selection ? getClipTransform(selection.clip) : null;
  const selectionBox =
    selection && selectionTransform && frame.width > 0 && !isPlaying
      ? selection.clip.kind === 'text' && selection.clip.text
        ? measureTextLayerBox(selection.clip.text, selectionTransform, frame)
        : getMediaLayerBox(
            selectionTransform,
            frame,
            selection.media?.width && selection.media.height
              ? selection.media.width / selection.media.height
              : null,
          )
      : null;
  const editingText =
    selection && selection.clip.id === editingTextClipId ? selection.clip.text : undefined;
  const findTextAtPointer = (event: ReactMouseEvent<HTMLDivElement>): TimelineClip | null => {
    const lastPress = lastTextPressRef.current;

    // Cú bấm đầu mở bảng thuộc tính làm khung co lại, chữ dịch chỗ; cú thứ hai vẫn tính cho chữ đó.
    if (
      lastPress &&
      event.timeStamp - lastPress.timeStamp <= doublePressMs &&
      Math.hypot(event.clientX - lastPress.clientX, event.clientY - lastPress.clientY) <=
        doublePressPixels
    ) {
      return lastPress.clip;
    }

    const rectangle = canvasRef.current?.getBoundingClientRect();
    return rectangle
      ? findTextClipAt(
          tracks,
          timelineTime,
          { x: event.clientX - rectangle.left, y: event.clientY - rectangle.top },
          frame,
        )
      : null;
  };
  const handleCanvasPointerDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    const textClip = findTextAtPointer(event);

    if (textClip) {
      lastTextPressRef.current = {
        clip: textClip,
        timeStamp: event.timeStamp,
        clientX: event.clientX,
        clientY: event.clientY,
      };
      onSelectClip(textClip);
    } else {
      onClearSelection();
    }
  };
  const handleStageDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const textClip = findTextAtPointer(event);
    lastTextPressRef.current = null;

    if (textClip) {
      onTextEditStart(textClip);
    }
  };
  const showLibraryControls = Boolean(media && !isPlaying && target?.mode === 'library');
  // Tệp âm thanh xem trong thư viện cũng phát bằng thẻ video (khung đen kèm nút điều khiển).
  const isVideoMedia = media?.kind === 'video' || media?.kind === 'audio';
  const firstPlayerIsActive = isVideoMedia && activePlayerIndex === 0;
  const secondPlayerIsActive = isVideoMedia && activePlayerIndex === 1;
  const transitionState = isTimelineMode ? transition : null;
  const attachCompanionVideo = useTransitionCompanionSync(
    transitionState?.companions ?? [],
    timelineTime,
    isPlaying,
  );
  const renderCompanions = (role: TransitionCompanion['role']) =>
    transitionState?.companions
      .filter((companion) => companion.role === role)
      .map((companion) => (
        <TransitionCompanionLayer
          key={companion.key}
          companion={companion}
          media={mediaItems.find((item) => item.id === companion.clip.mediaId)}
          frame={frame}
          background={background}
          attachVideo={attachCompanionVideo(companion.key)}
        />
      ));
  const isVideoLoading = useVideoLoading(
    activePlayerIndex === 0 ? firstPlayerRef : secondPlayerRef,
    isVideoMedia,
    previewLoadingDelayMs,
  );

  return (
    <section className="preview-workspace" aria-label="Khu vực xem trước">
      <div className="preview-overlay-start">
        <CanvasRatioMenu
          canvas={canvas}
          background={background}
          originalCanvas={originalCanvas}
          onChange={onCanvasChange}
          onBackgroundChange={onBackgroundChange}
        />
      </div>

      <div
        ref={(element) => {
          setStageElement(element);
          stageRef.current = element;
        }}
        className="preview-stage"
        onDoubleClick={isTimelineMode ? handleStageDoubleClick : undefined}
      >
        {/* Bấm vào chữ thì chọn, nháy đúp để gõ; bấm chỗ trống (khung chọn tự chặn sự kiện) thì bỏ chọn như CapCut. */}
        <div
          ref={canvasRef}
          className={`preview-canvas${isTimelineMode ? ' preview-canvas-timeline' : ''}`}
          style={{
            width: frame.width,
            height: frame.height,
            ...(isTimelineMode ? { background } : {}),
          }}
          onPointerDown={isTimelineMode ? handleCanvasPointerDown : undefined}
        >
          {/* Nội dung bị cắt theo khung; khung chọn nằm ngoài để tay nắm ở góc vẫn bấm được khi lớp phủ kín khung. */}
          <div className="preview-canvas-content">
            {/* Chuyển cảnh: clip trước chạy tiếp nằm dưới, clip sau phát sớm nằm trên lớp bộ phát chính. */}
            {renderCompanions('outgoing')}
            <div
              className="preview-main-layer"
              style={
                transitionState?.main
                  ? getTransitionLayerStyle(transitionState.main, background)
                  : undefined
              }
            >
              <video
                ref={firstPlayerRef}
                style={mainStyle}
                className={`local-video-player ${
                  firstPlayerIsActive ? 'local-video-player-active' : 'local-video-player-standby'
                }`}
                preload="auto"
                controls={showLibraryControls && firstPlayerIsActive}
                playsInline
                aria-hidden={!firstPlayerIsActive}
              >
                Trình duyệt của bạn không hỗ trợ phát video.
              </video>
              <video
                ref={secondPlayerRef}
                style={mainStyle}
                className={`local-video-player ${
                  secondPlayerIsActive ? 'local-video-player-active' : 'local-video-player-standby'
                }`}
                preload="auto"
                controls={showLibraryControls && secondPlayerIsActive}
                playsInline
                aria-hidden={!secondPlayerIsActive}
              >
                Trình duyệt của bạn không hỗ trợ phát video.
              </video>
              {media?.kind === 'image' ? (
                // eslint-disable-next-line @next/next/no-img-element -- ảnh từ blob/R2 qua redirect, next/image không tối ưu được.
                <img
                  className="local-image-preview"
                  src={media.objectUrl}
                  alt={media.name}
                  style={mainStyle}
                />
              ) : null}
            </div>
            {renderCompanions('incoming')}
            {transitionState?.dip ? (
              <div
                className="transition-dip"
                style={{
                  background: transitionState.dip.color,
                  opacity: transitionState.dip.opacity,
                }}
              />
            ) : null}
            {isTimelineMode && frame.width > 0 ? (
              <TimelineLayers
                tracks={tracks}
                mediaItems={mediaItems}
                timelineTime={timelineTime}
                isPlaying={isPlaying}
                frame={frame}
                editingClipId={editingText ? editingTextClipId : null}
              />
            ) : null}
          </div>
          {isTimelineMode && editingText && selectionTransform ? (
            <PreviewTextEditor
              key={editingTextClipId}
              text={editingText}
              transform={selectionTransform}
              frameHeight={frame.height}
              onChange={onTextEditChange}
              onFinish={onTextEditFinish}
            />
          ) : isTimelineMode && selectionBox && selectionTransform ? (
            <PreviewSelection
              box={selectionBox}
              frame={frame}
              transform={selectionTransform}
              onTransformStart={onTransformStart}
              onTransformChange={onTransformChange}
              onTransformEnd={onTransformEnd}
              onTransformCancel={onTransformCancel}
            />
          ) : null}
        </div>
        {isVideoLoading ? (
          <div className="preview-loading" role="status">
            <LoaderCircle className="processing-spinner" size={16} aria-hidden="true" />
            Đang tải video…
          </div>
        ) : null}
        <Button
          className="preview-fullscreen-exit"
          type="text"
          icon={<Minimize2 size={18} />}
          aria-label="Thoát toàn màn hình"
          title="Thoát toàn màn hình (Esc)"
          onClick={() => void document.exitFullscreen()}
        />
        {!media && !isTimelineGap ? (
          <div className="preview-empty">
            <span className="preview-empty-icon" aria-hidden="true">
              <MonitorPlay size={26} />
            </span>
            <strong>Chọn phương tiện để xem trước</strong>
            <p>Chọn video hoặc ảnh trong thư viện để xem trước.</p>
          </div>
        ) : null}
      </div>

      {playbackError ? (
        <p className="preview-status-error" role="alert">
          {playbackError}
        </p>
      ) : null}
    </section>
  );
}

export function LocalVideoEditor() {
  const [editorState, dispatch] = useReducer(editorReducer, initialEditorState);
  const timelineHistory = editorState.timelineHistory;
  const timelineTracks = timelineHistory.present.tracks;
  const selectedClipId = timelineHistory.present.selectedClipId;
  const [libraryMessage, setLibraryMessage] = useState<string | null>(null);
  const [activeDragData, setActiveDragData] = useState<EditorDragData | null>(null);
  const [currentTimelineTime, setCurrentTimelineTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [previewControlMode, setPreviewControlMode] = useState<PreviewControlMode>('library');
  const [previewRequestVersion, setPreviewRequestVersion] = useState(0);
  const [timelineZoomRequest, setTimelineZoomRequest] = useState<TimelineZoomRequest>({
    version: 0,
    pixelsPerSecond: null,
  });
  const [canvas, setCanvas] = useState<ProjectCanvas>(defaultProjectCanvas);
  const [background, setBackground] = useState(defaultCanvasBackground);
  const [leftPanel, setLeftPanel] = useState<LeftPanel>('media');
  // Dự án đã mở; mỗi dự án có thư viện riêng nên nạp thư viện sau khi biết dự án.
  const [libraryProjectId, setLibraryProjectId] = useState<string | null>(null);
  const [isProjectAssetPickerOpen, setIsProjectAssetPickerOpen] = useState(false);
  // Điểm nối đang chọn (id clip bên trái); không thuộc lịch sử hoàn tác như chọn clip.
  const [selectedJointClipId, setSelectedJointClipId] = useState<string | null>(null);
  const [editingTextClipId, setEditingTextClipId] = useState<string | null>(null);
  const editorLayout = useEditorLayout();
  const { layout } = editorLayout;
  const transformStartRef = useRef<{ transform: TimelineClipTransform; textSize: number } | null>(
    null,
  );
  const filmstripFrameManager = useFilmstripFrameManager();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const firstPreviewPlayerRef = useRef<HTMLVideoElement>(null);
  const secondPreviewPlayerRef = useRef<HTMLVideoElement>(null);
  const previewStageRef = useRef<HTMLDivElement>(null);
  const previewPlayerRefs = useMemo(
    () => [firstPreviewPlayerRef, secondPreviewPlayerRef] as const,
    [],
  );
  const dndClickReleaseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const didDndDragRef = useRef(false);
  const processingQueueRef = useRef<LocalMediaItem[]>([]);
  const isProcessingQueueRef = useRef(false);
  const isMountedRef = useRef(true);
  const resourcesRef = useRef(new Map<string, ManagedMediaResource>());
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
  );

  const releaseMediaResource = (id: string) => {
    filmstripFrameManager.removeMedia(id);
    const resource = resourcesRef.current.get(id);

    if (resource) {
      resource.abortController.abort();
      URL.revokeObjectURL(resource.objectUrl);

      if (resource.thumbnailUrl) {
        URL.revokeObjectURL(resource.thumbnailUrl);
      }

      resourcesRef.current.delete(id);
    }

    processingQueueRef.current = processingQueueRef.current.filter((item) => item.id !== id);
  };

  const { enqueueUpload, pauseUpload, discardUpload } = useMediaUploads({
    onSessionCreated: (mediaId, assetId) => {
      // Chọn lại tệp đang tải dở: phiên cũ được dùng tiếp nên bỏ mục giữ chỗ nạp từ máy chủ.
      if (assetId !== mediaId) {
        releaseMediaResource(assetId);
        dispatch({ type: 'remove-upload-placeholder', id: assetId });
      }

      dispatch({ type: 'update-media', id: mediaId, changes: { assetId } });
    },
    onUploadChange: (mediaId, upload) => {
      dispatch({ type: 'update-media', id: mediaId, changes: { upload } });
    },
    onUploadCompleted: (mediaId, asset: AssetResponse) => {
      dispatch({
        type: 'update-media',
        id: mediaId,
        changes: {
          assetId: asset.id,
          width: asset.width,
          height: asset.height,
          upload: { status: 'uploaded', progress: 100, errorMessage: null },
        },
      });
    },
  });

  useEffect(() => {
    const resources = resourcesRef.current;
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
      processingQueueRef.current = [];

      for (const resource of resources.values()) {
        resource.abortController.abort();
        URL.revokeObjectURL(resource.objectUrl);

        if (resource.thumbnailUrl) {
          URL.revokeObjectURL(resource.thumbnailUrl);
        }
      }

      resources.clear();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (dndClickReleaseTimerRef.current !== null) {
        clearTimeout(dndClickReleaseTimerRef.current);
      }
    };
  }, []);

  const processMediaQueue = () => {
    if (isProcessingQueueRef.current) {
      return;
    }

    isProcessingQueueRef.current = true;

    void (async () => {
      try {
        while (processingQueueRef.current.length > 0 && isMountedRef.current) {
          const item = processingQueueRef.current.shift();

          if (!item) {
            continue;
          }

          const resource = resourcesRef.current.get(item.id);

          if (!resource) {
            continue;
          }

          try {
            const { duration, width, height } = await readLocalVideoMetadata(
              resource.objectUrl,
              resource.abortController.signal,
            );

            if (!isMountedRef.current || resourcesRef.current.get(item.id) !== resource) {
              continue;
            }

            dispatch({ type: 'update-media', id: item.id, changes: { duration, width, height } });

            // Tệp âm thanh không có hình nên không tạo ảnh xem trước.
            if (item.kind === 'audio') {
              dispatch({
                type: 'update-media',
                id: item.id,
                changes: { status: 'ready', errorMessage: null },
              });
              continue;
            }

            const thumbnailBlob = await createLocalVideoThumbnail(
              resource.objectUrl,
              duration,
              resource.abortController.signal,
            );

            if (!isMountedRef.current || resourcesRef.current.get(item.id) !== resource) {
              continue;
            }

            const thumbnailUrl = URL.createObjectURL(thumbnailBlob);
            resource.thumbnailUrl = thumbnailUrl;
            dispatch({
              type: 'update-media',
              id: item.id,
              changes: { thumbnailUrl, status: 'ready', errorMessage: null },
            });
          } catch (error) {
            if (
              !isAbortError(error) &&
              isMountedRef.current &&
              resourcesRef.current.get(item.id) === resource
            ) {
              dispatch({
                type: 'update-media',
                id: item.id,
                changes: {
                  status: 'error',
                  errorMessage:
                    item.file && item.contentType === 'video/quicktime'
                      ? unplayableMovMessage
                      : getLocalMediaErrorMessage(error),
                },
              });
            }
          }
        }
      } finally {
        isProcessingQueueRef.current = false;

        if (processingQueueRef.current.length > 0 && isMountedRef.current) {
          processMediaQueue();
        }
      }
    })();
  };

  // Thêm tệp từ máy chủ vào thư viện đang hiện (lúc mở dự án hoặc khi lấy từ dự án khác).
  const registerLibraryAssets = (assets: AssetResponse[]) => {
    const items = assets.map((asset) => {
      const item = createLibraryMediaItem(asset);

      resourcesRef.current.set(item.id, {
        objectUrl: item.objectUrl,
        thumbnailUrl: null,
        abortController: new AbortController(),
      });

      return item;
    });

    if (items.length === 0) {
      return;
    }

    dispatch({ type: 'add-media', items });
    processingQueueRef.current.push(
      ...items.filter((item) => item.kind === 'video' && item.status === 'processing'),
    );
    processMediaQueue();
  };

  const addLibraryAssets = useEffectEvent(registerLibraryAssets);

  const showLibraryLoadError = useEffectEvent(() => {
    setLibraryMessage(
      'Không tải được thư viện từ máy chủ. Tệp mới vẫn xem được trong trình duyệt nhưng có thể chưa tải lên được.',
    );
  });

  useEffect(() => {
    if (!libraryProjectId) {
      return;
    }

    const controller = new AbortController();

    listAssets(controller.signal, libraryProjectId)
      .then(({ assets }) => addLibraryAssets(assets))
      .catch((error: unknown) => {
        if (!controller.signal.aborted && !isAbortError(error)) {
          showLibraryLoadError();
        }
      });

    return () => controller.abort();
  }, [libraryProjectId]);

  const refreshServerMediaUrls = useEffectEvent((assets: AssetResponse[]) => {
    for (const asset of assets) {
      const item = editorState.mediaItems.find((mediaItem) => mediaItem.id === asset.id);

      if (!item || item.file !== null || !asset.contentUrl) {
        continue;
      }

      dispatch({
        type: 'update-media',
        id: item.id,
        changes: {
          objectUrl: asset.previewUrl ?? asset.contentUrl,
          thumbnailUrl:
            asset.kind === 'image' ? asset.contentUrl : (asset.thumbnailUrl ?? item.thumbnailUrl),
        },
      });
    }
  });

  useEffect(() => {
    const controller = new AbortController();
    const timer = setInterval(() => {
      listAssets(controller.signal)
        .then(({ assets }) => refreshServerMediaUrls(assets))
        .catch(() => undefined);
    }, mediaUrlRefreshIntervalMs);

    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, []);

  const hasPendingPreviewProxy = editorState.mediaItems.some(
    (item) => item.file === null && item.proxyStatus === 'pending',
  );

  const applyPreviewProxyUpdates = useEffectEvent((assets: AssetResponse[]) => {
    for (const asset of assets) {
      const item = editorState.mediaItems.find((mediaItem) => mediaItem.id === asset.id);

      if (!item || item.file !== null || item.proxyStatus !== 'pending') {
        continue;
      }

      if (asset.previewUrl) {
        dispatch({
          type: 'update-media',
          id: item.id,
          changes: { objectUrl: asset.previewUrl, proxyStatus: 'ready' },
        });
      } else if (asset.proxyStatus !== 'pending') {
        dispatch({
          type: 'update-media',
          id: item.id,
          changes: { proxyStatus: asset.proxyStatus },
        });
      }
    }
  });

  useEffect(() => {
    if (!hasPendingPreviewProxy) {
      return;
    }

    const controller = new AbortController();
    const timer = setInterval(() => {
      listAssets(controller.signal)
        .then(({ assets }) => applyPreviewProxyUpdates(assets))
        .catch(() => undefined);
    }, previewProxyPollIntervalMs);

    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [hasPendingPreviewProxy]);

  const handleImport = (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';

    if (selectedFiles.length === 0) {
      return;
    }

    if (!libraryProjectId) {
      setLibraryMessage('Đang mở dự án, chọn lại tệp sau giây lát.');
      return;
    }

    const projectId = libraryProjectId;
    const acceptedFiles = selectedFiles.flatMap((file) => {
      const contentType = getMediaContentType(file);
      return contentType ? [{ file, contentType }] : [];
    });
    const invalidFileCount = selectedFiles.length - acceptedFiles.length;

    if (acceptedFiles.length === 0) {
      setLibraryMessage(
        `Không có tệp video MP4/MOV, ảnh JPG/PNG/WebP hoặc âm thanh MP3/WAV/M4A/AAC hợp lệ. Đã bỏ qua ${invalidFileCount} tệp.`,
      );
      return;
    }

    const items = acceptedFiles.map<LocalMediaItem>(({ file, contentType }) => {
      const id = crypto.randomUUID();
      const objectUrl = URL.createObjectURL(file);
      const kind = getMediaKind(contentType);

      resourcesRef.current.set(id, {
        objectUrl,
        thumbnailUrl: null,
        abortController: new AbortController(),
      });

      return {
        id,
        kind,
        name: file.name,
        size: file.size,
        contentType,
        file,
        objectUrl,
        duration: null,
        width: null,
        height: null,
        thumbnailUrl: kind === 'image' ? objectUrl : null,
        status: kind === 'image' ? 'ready' : 'processing',
        errorMessage: null,
        assetId: null,
        proxyStatus: null,
        upload: { status: 'queued', progress: 0, errorMessage: null },
      };
    });

    dispatch({ type: 'add-media', items });
    processingQueueRef.current.push(...items.filter((item) => item.kind !== 'image'));

    for (const item of items.filter((mediaItem) => mediaItem.kind === 'image')) {
      readLocalImageSize(item.objectUrl)
        .then((size) => dispatch({ type: 'update-media', id: item.id, changes: size }))
        .catch(() => undefined);
    }
    processMediaQueue();

    for (const item of items) {
      if (item.file) {
        enqueueUpload({
          mediaId: item.id,
          file: item.file,
          contentType: item.contentType,
          projectId,
        });
      }
    }

    const acceptedMessage = `Đã thêm ${items.length} tệp vào thư viện, đang tải lên máy chủ.`;
    setLibraryMessage(
      invalidFileCount > 0
        ? `${acceptedMessage} Đã bỏ qua ${invalidFileCount} tệp không hợp lệ.`
        : acceptedMessage,
    );
  };

  const handleRemove = async (id: string) => {
    const item = editorState.mediaItems.find((mediaItem) => mediaItem.id === id);

    if (!item) {
      return;
    }

    if (getAllTimelineClips(timelineTracks).some((clip) => clip.mediaId === id)) {
      setLibraryMessage('Video này đang được sử dụng trong dòng thời gian.');
      return;
    }

    discardUpload(id);

    if (item.assetId && libraryProjectId) {
      try {
        await removeProjectAsset(libraryProjectId, item.assetId);
      } catch (error) {
        setLibraryMessage(getLocalMediaErrorMessage(error));

        if (item.file && ['queued', 'uploading', 'finalizing'].includes(item.upload.status)) {
          dispatch({
            type: 'update-media',
            id,
            changes: { upload: { ...item.upload, status: 'paused' } },
          });
        }

        return;
      }
    }

    pauseTimelinePlayback();
    setPlaybackError(null);
    releaseMediaResource(id);
    dispatch({ type: 'remove-media', id });
    setLibraryMessage(null);
  };

  const handleResumeUpload = (id: string) => {
    const item = editorState.mediaItems.find((mediaItem) => mediaItem.id === id);

    if (item?.file && libraryProjectId) {
      enqueueUpload({
        mediaId: item.id,
        file: item.file,
        contentType: item.contentType,
        projectId: libraryProjectId,
      });
    }
  };

  const clearDragState = () => {
    setActiveDragData(null);
  };

  const scheduleDndClickRelease = () => {
    if (dndClickReleaseTimerRef.current !== null) {
      clearTimeout(dndClickReleaseTimerRef.current);
    }

    dndClickReleaseTimerRef.current = setTimeout(() => {
      didDndDragRef.current = false;
      dndClickReleaseTimerRef.current = null;
    }, 0);
  };

  const handleDragStart = (event: DragStartEvent) => {
    const dragData = readEditorDragData(event.active.data.current);

    pauseTimelinePlayback();
    setPlaybackError(null);

    if (dndClickReleaseTimerRef.current !== null) {
      clearTimeout(dndClickReleaseTimerRef.current);
      dndClickReleaseTimerRef.current = null;
    }

    didDndDragRef.current = true;
    setActiveDragData(dragData);
  };

  // Chỗ thả do EditorTimeline tính và báo qua onDropMedia/onMoveClip; ở đây chỉ dọn trạng thái kéo.
  const handleDragEnd = () => {
    clearDragState();
    scheduleDndClickRelease();
  };

  const showTimelineEdit = () => {
    setPreviewControlMode('timeline');
    setPreviewRequestVersion((version) => version + 1);
  };

  const createReadyMediaClip = (mediaId: string): TimelineClip | null => {
    const media = editorState.mediaItems.find((item) => item.id === mediaId);

    return media?.status === 'ready'
      ? createTimelineClip(media.id, media.kind, media.duration)
      : null;
  };

  const handleDropMedia = (mediaId: string, target: TimelineDropTarget) => {
    const clip = createReadyMediaClip(mediaId);

    if (!clip) {
      return;
    }

    dispatch({ type: 'add-timeline-clip', clip, target, newTrackId: crypto.randomUUID() });
    showTimelineEdit();
  };

  const handleMoveClip = (clipId: string, target: TimelineDropTarget) => {
    dispatch({ type: 'move-timeline-clip', clipId, target, newTrackId: crypto.randomUUID() });
    showTimelineEdit();
  };

  const handleClearSelection = () => {
    setSelectedJointClipId(null);
    dispatch({ type: 'clear-timeline-selection' });
  };

  const openLeftPanel = (panel: LeftPanel) => {
    setLeftPanel(panel);

    if (layout.isLibraryCollapsed) {
      editorLayout.toggleLibrary();
    }
  };

  const handleSelectJoint = (leftClipId: string) => {
    dispatch({ type: 'clear-timeline-selection' });
    setSelectedJointClipId(leftClipId);
    openLeftPanel('transition');
  };

  const handleTransitionChange = (
    leftClipId: string,
    transition: TimelineClipTransition | null,
    transient: boolean,
  ) => {
    pauseTimelinePlayback();
    dispatch({ type: 'set-timeline-transition', leftClipId, transition, transient });
  };

  const handlePickTransition = (type: ProjectTransitionType) => {
    if (!transitionTargetJoint) {
      return;
    }

    handleTransitionChange(
      transitionTargetJoint.leftClipId,
      {
        type,
        duration: transitionTargetJoint.transition?.duration ?? defaultTransitionDuration,
      },
      false,
    );
    setSelectedJointClipId(transitionTargetJoint.leftClipId);
    dispatch({ type: 'clear-timeline-selection' });
    showTimelineEdit();
  };

  // Cả lần gõ là một giao dịch nên hoàn tác một bước.
  const handleTextEditStart = (clip: TimelineClip) => {
    pauseTimelinePlayback();
    setSelectedJointClipId(null);
    dispatch({ type: 'begin-timeline-trim', clipId: clip.id });
    setEditingTextClipId(clip.id);
  };

  const handleTextEditChange = (content: string) => {
    if (selectedTimelineClip?.text) {
      handleClipChange({ text: { ...selectedTimelineClip.text, content } }, true);
    }
  };

  const handleTextEditFinish = (content: string) => {
    // Để trống thì giữ nội dung cũ, tránh clip chữ vô hình trên khung.
    dispatch({ type: content.trim() ? 'commit-timeline-trim' : 'cancel-timeline-trim' });
    setEditingTextClipId(null);
  };

  const handleAddText = () => {
    pauseTimelinePlayback();
    const clip = createTextClip(safeTimelineTime);

    dispatch({
      type: 'add-timeline-clip',
      clip,
      target: { kind: 'new-track', start: clip.start },
      newTrackId: crypto.randomUUID(),
    });
    showTimelineEdit();
    handleTextEditStart(clip);
  };

  const handleClipChange = (changes: ClipChanges, transient: boolean) => {
    if (selectedClipId) {
      dispatch({ type: 'update-timeline-clip', clipId: selectedClipId, changes, transient });
    }
  };

  const handleClipEditStart = () => {
    if (selectedTimelineClip) {
      pauseTimelinePlayback();
      dispatch({ type: 'begin-timeline-trim', clipId: selectedTimelineClip.id });
    }
  };

  const handlePreviewTransformStart = () => {
    if (!selectedTimelineClip) {
      return;
    }

    transformStartRef.current = {
      transform: getClipTransform(selectedTimelineClip),
      textSize: selectedTimelineClip.text?.size ?? 0,
    };
    handleClipEditStart();
  };

  const handlePreviewTransformChange = (change: { x: number; y: number; scaleFactor: number }) => {
    const start = transformStartRef.current;

    if (!selectedTimelineClip || !start) {
      return;
    }

    // Chữ đổi cỡ chữ (CapCut không thu phóng chữ bằng scale), media đổi scale.
    const changes: ClipChanges =
      selectedTimelineClip.kind === 'text' && selectedTimelineClip.text
        ? {
            transform: { ...start.transform, x: change.x, y: change.y },
            text: {
              ...selectedTimelineClip.text,
              size: Math.min(200, Math.max(1, Math.round(start.textSize * change.scaleFactor))),
            },
          }
        : {
            transform: {
              ...start.transform,
              x: change.x,
              y: change.y,
              scale: Math.min(20, Math.max(0.05, start.transform.scale * change.scaleFactor)),
            },
          };

    handleClipChange(changes, true);
  };

  const handlePreviewTransformEnd = () => {
    transformStartRef.current = null;
    dispatch({ type: 'commit-timeline-trim' });
  };

  const handlePreviewTransformCancel = () => {
    transformStartRef.current = null;
    dispatch({ type: 'cancel-timeline-trim' });
  };

  const handleToggleTrackMute = (trackId: string) => {
    dispatch({ type: 'toggle-track-mute', trackId });
  };

  const handleDragCancel = () => {
    clearDragState();
    scheduleDndClickRelease();
  };

  const playbackSegments = useMemo(
    () => getMainTrackPlaybackSegments(timelineTracks),
    [timelineTracks],
  );
  const hasTimelineClips = getAllTimelineClips(timelineTracks).length > 0;
  const timelineDuration = getTimelineTracksDuration(timelineTracks);
  const safeTimelineTime = clampTimelineTime(currentTimelineTime, timelineDuration);
  const mediaDurations = useMemo(
    () => new Map(editorState.mediaItems.map((media) => [media.id, media.duration])),
    [editorState.mediaItems],
  );
  const transitionPreview = getTransitionPreviewState(
    timelineTracks,
    safeTimelineTime,
    mediaDurations,
  );
  const timelinePosition = getTimelinePositionAtTime(
    playbackSegments,
    safeTimelineTime,
    mediaDurations,
  );
  const selectedTimelineClip = selectedClipId
    ? (findTimelineClip(timelineTracks, selectedClipId)?.clip ?? null)
    : null;
  const transitionJoints = getTimelineTransitionJoints(timelineTracks);
  const selectedJoint =
    transitionJoints.find((joint) => joint.leftClipId === selectedJointClipId) ?? null;
  // Bảng chuyển cảnh áp vào điểm nối đang chọn, hoặc điểm nối sau (clip cuối thì trước) clip đang chọn.
  const transitionTargetJoint: TimelineTransitionJoint | null =
    selectedJoint ??
    transitionJoints.find((joint) => joint.leftClipId === selectedClipId) ??
    transitionJoints.find((joint) => joint.rightClipId === selectedClipId) ??
    null;
  const isTrimTransactionActive = timelineHistory.trimTransactionStart !== null;
  const timelineCutPosition = isTrimTransactionActive
    ? null
    : getTimelineCutTarget(timelineTracks, safeTimelineTime, selectedClipId);
  const canUndoTimeline = timelineHistory.past.length > 0 && !isTrimTransactionActive;
  const canRedoTimeline = timelineHistory.future.length > 0 && !isTrimTransactionActive;
  const libraryMedia =
    editorState.mediaItems.find((item) => item.id === editorState.activeMediaId) ?? null;
  const timelineMedia =
    editorState.mediaItems.find((item) => item.id === timelinePosition?.clip.mediaId) ?? null;
  const previewMedia = previewControlMode === 'timeline' ? timelineMedia : libraryMedia;
  const isTimelineGap = previewControlMode === 'timeline' && timelinePosition?.clip.kind === 'gap';
  const mainClip = timelinePosition?.clip.clipId
    ? (findTimelineClip(timelineTracks, timelinePosition.clip.clipId)?.clip ?? null)
    : null;
  // Chỉ cho kéo trên khung xem trước khi clip đang chọn có mặt ở vị trí playhead.
  const previewSelection =
    selectedTimelineClip &&
    selectedTimelineClip.kind !== 'audio' &&
    selectedTimelineClip.start <= safeTimelineTime + timelineComparisonEpsilon &&
    safeTimelineTime < getTimelineClipEnd(selectedTimelineClip)
      ? {
          clip: selectedTimelineClip,
          media:
            editorState.mediaItems.find((item) => item.id === selectedTimelineClip.mediaId) ?? null,
        }
      : null;
  const previewSourceTime = useThrottledValue(
    timelinePosition?.sourceTime ?? null,
    trimPreviewSeekIntervalMs,
    isTrimTransactionActive,
  );
  const previewTarget = useMemo<LocalVideoPreviewTarget | null>(() => {
    if (!previewMedia || previewMedia.kind === 'image') {
      return null;
    }

    return {
      mediaId: previewMedia.id,
      objectUrl: previewMedia.objectUrl,
      mode: previewControlMode,
      requestVersion: previewRequestVersion,
      sourceTime: previewControlMode === 'timeline' ? previewSourceTime : null,
    };
  }, [previewControlMode, previewMedia, previewRequestVersion, previewSourceTime]);
  const {
    activePlayerIndex,
    beginTimelineScrub,
    cancelTimelineScrub,
    endTimelineScrub,
    pauseTimelinePlayback,
    playTimeline,
    requestTimelineScrub,
  } = useLocalVideoPreview(previewPlayerRefs, {
    clips: playbackSegments,
    currentTimelineTime: safeTimelineTime,
    isPlaying,
    mediaItems: editorState.mediaItems,
    target: previewTarget,
    onIsPlayingChange: setIsPlaying,
    onPlaybackError: setPlaybackError,
    onTimelineTimeChange: setCurrentTimelineTime,
  });
  const projectPersistence = useProjectPersistence({
    tracks: timelineTracks,
    canvas,
    background,
    mediaItems: editorState.mediaItems,
    onProjectLoaded: (tracks, loadedCanvas, loadedBackground, projectId) => {
      setLibraryProjectId(projectId);
      dispatch({ type: 'load-timeline', tracks });
      setCanvas(loadedCanvas);
      setBackground(loadedBackground);
      setCurrentTimelineTime(0);
      // Dự án đã có clip thì hiện ngay bản dựng; dự án trống vẫn xem tệp trong thư viện.
      setPreviewControlMode(
        tracks.some((track) => track.clips.length > 0) ? 'timeline' : 'library',
      );
      setTimelineZoomRequest((request) => ({
        version: request.version + 1,
        pixelsPerSecond: readTimelineZoom(projectId),
      }));
    },
  });

  // Toàn màn hình cả khung xem trước (video chính, lớp phủ, chữ) chứ không riêng thẻ video.
  const handleToggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
      return;
    }

    previewStageRef.current?.requestFullscreen().catch(() => {
      setPlaybackError('Trình duyệt không cho phép xem toàn màn hình.');
    });
  };

  const handleToggleTimelinePlayback = () => {
    if (isPlaying) {
      pauseTimelinePlayback();
      return;
    }

    if (!hasTimelineClips || isTrimTransactionActive) {
      return;
    }

    setPlaybackError(null);
    setPreviewControlMode('timeline');
    void playTimeline();
  };

  const handleLibrarySelect = (id: string) => {
    if (didDndDragRef.current) {
      return;
    }

    pauseTimelinePlayback();
    setPlaybackError(null);

    const clip = createReadyMediaClip(id);
    const insertion = clip
      ? getMediaInsertion(timelineTracks, safeTimelineTime, {
          duration: getTimelineClipDuration(clip),
          isAudio: clip.kind === 'audio',
        })
      : null;

    // Tệp chưa chèn được (đang xử lý hoặc lỗi) thì chỉ mở xem.
    if (!clip || !insertion) {
      dispatch({ type: 'select-media', id });
      setPreviewControlMode('library');
      return;
    }

    dispatch({
      type: 'add-timeline-clip',
      clip,
      target: insertion.target,
      newTrackId: crypto.randomUUID(),
    });
    setSelectedJointClipId(null);
    setCurrentTimelineTime(insertion.time);
    showTimelineEdit();
  };

  const handleTimelineSeek = (time: number) => {
    if (didDndDragRef.current) {
      return;
    }

    pauseTimelinePlayback();
    setPlaybackError(null);
    setCurrentTimelineTime(clampTimelineTime(time, timelineDuration));
    setPreviewControlMode('timeline');
    setPreviewRequestVersion((version) => version + 1);
  };

  const handleTimelineScrubStart = () => {
    beginTimelineScrub();
    setPlaybackError(null);
    setPreviewControlMode('timeline');
  };

  const handleTimelineScrubMove = (time: number) => {
    requestTimelineScrub(time);
  };

  const handleTimelineScrubEnd = (time: number) => {
    endTimelineScrub(time);
  };

  const handleTimelineScrubCancel = () => {
    cancelTimelineScrub();
  };

  const handleTimelineClipSelect = (clip: TimelineClip) => {
    if (!didDndDragRef.current) {
      setSelectedJointClipId(null);
      dispatch({ type: 'select-timeline-clip', clip });

      if (previewControlMode !== 'timeline') {
        showTimelineEdit();
      }
    }
  };

  const handleTimelineTrimStart = (clip: TimelineClip) => {
    pauseTimelinePlayback();
    setPlaybackError(null);
    dispatch({ type: 'begin-timeline-trim', clipId: clip.id });
    setPreviewControlMode('timeline');
  };

  const handleTimelineTrimCommit = () => {
    dispatch({ type: 'commit-timeline-trim' });
    setPreviewControlMode('timeline');
    setPreviewRequestVersion((version) => version + 1);
  };

  const handleTimelineTrimCancel = () => {
    dispatch({ type: 'cancel-timeline-trim' });
    setPreviewControlMode('timeline');
    setPreviewRequestVersion((version) => version + 1);
  };

  const handleTimelineClipTrim = (
    clipId: string,
    edge: TimelineTrimEdge,
    requestedSourceTime: number,
    mediaDuration: number,
  ) => {
    const nextTimelineDuration = getTimelineTracksDuration(
      trimTimelineTrackClip(
        timelineHistory.trimTransactionStart?.tracks ?? timelineTracks,
        clipId,
        edge,
        requestedSourceTime,
        mediaDuration,
      ),
    );

    dispatch({
      type: 'trim-timeline-clip',
      clipId,
      edge,
      requestedSourceTime,
      mediaDuration,
    });
    setCurrentTimelineTime((time) => clampTimelineTime(time, nextTimelineDuration));
    setPreviewControlMode('timeline');
  };

  const handleSplitAtPlayhead = () => {
    if (!timelineCutPosition) {
      return;
    }

    pauseTimelinePlayback();
    setPlaybackError(null);
    dispatch({
      type: 'split-timeline-clip',
      clipId: timelineCutPosition.clip.id,
      sourceTime: timelineCutPosition.sourceTime,
      leftClipId: crypto.randomUUID(),
      rightClipId: crypto.randomUUID(),
    });
    setPreviewControlMode('timeline');
    setPreviewRequestVersion((version) => version + 1);
  };

  const handleRemoveClipSide = (side: TimelineCutSide) => {
    if (!timelineCutPosition) {
      return;
    }

    pauseTimelinePlayback();
    setPlaybackError(null);
    dispatch({
      type: 'remove-timeline-clip-side',
      clipId: timelineCutPosition.clip.id,
      side,
      sourceTime: timelineCutPosition.sourceTime,
    });

    // Track chính dồn phần còn lại về đầu clip nên playhead đi theo điểm cắt; track phủ giữ nguyên vị trí.
    if (side === 'left' && timelineCutPosition.trackIndex === 0) {
      setCurrentTimelineTime(timelineCutPosition.clip.start);
    }

    setPreviewControlMode('timeline');
    setPreviewRequestVersion((version) => version + 1);
  };

  const handleDeleteSelectedClip = () => {
    if (!selectedTimelineClip) {
      return;
    }

    pauseTimelinePlayback();
    setPlaybackError(null);
    const nextTracks = deleteTimelineTrackClip(timelineTracks, selectedTimelineClip.id);

    dispatch({ type: 'delete-timeline-clip', clipId: selectedTimelineClip.id });
    setCurrentTimelineTime((time) =>
      clampTimelineTime(time, getTimelineTracksDuration(nextTracks)),
    );
    setPreviewControlMode('timeline');
    setPreviewRequestVersion((version) => version + 1);
  };

  const handleUndoTimeline = () => {
    const previousSnapshot = timelineHistory.past.at(-1);

    if (!previousSnapshot || timelineHistory.trimTransactionStart) {
      return;
    }

    pauseTimelinePlayback();
    setPlaybackError(null);
    dispatch({ type: 'undo-timeline-edit' });
    setCurrentTimelineTime((time) =>
      clampTimelineTime(time, getTimelineTracksDuration(previousSnapshot.tracks)),
    );
    setPreviewControlMode('timeline');
    setPreviewRequestVersion((version) => version + 1);
  };

  const handleRedoTimeline = () => {
    const nextSnapshot = timelineHistory.future[0];

    if (!nextSnapshot || timelineHistory.trimTransactionStart) {
      return;
    }

    pauseTimelinePlayback();
    setPlaybackError(null);
    dispatch({ type: 'redo-timeline-edit' });
    setCurrentTimelineTime((time) =>
      clampTimelineTime(time, getTimelineTracksDuration(nextSnapshot.tracks)),
    );
    setPreviewControlMode('timeline');
    setPreviewRequestVersion((version) => version + 1);
  };

  const handleEditorKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.altKey ||
      isEditableKeyboardTarget(event.target) ||
      isModalOpen()
    ) {
      return;
    }

    const key = event.key.toLowerCase();
    const hasPrimaryModifier = event.ctrlKey || event.metaKey;
    const hasAnyModifier = hasPrimaryModifier || event.shiftKey;
    const isUndo = hasPrimaryModifier && key === 'z' && !event.shiftKey;
    const isShiftRedo = hasPrimaryModifier && key === 'z' && event.shiftKey;
    const isWindowsRedo = event.ctrlKey && !event.metaKey && key === 'y' && !event.shiftKey;

    if (isUndo && canUndoTimeline) {
      event.preventDefault();
      handleUndoTimeline();
    } else if ((isShiftRedo || isWindowsRedo) && canRedoTimeline) {
      event.preventDefault();
      handleRedoTimeline();
    } else if (key === ' ' && !hasAnyModifier) {
      // Chặn cả hành vi mặc định để Space không bấm lại nút đang được focus.
      event.preventDefault();

      if (!event.repeat) {
        handleToggleTimelinePlayback();
      }
    } else if (hasPrimaryModifier && key === 'b' && !event.shiftKey) {
      event.preventDefault();
      handleSplitAtPlayhead();
    } else if (
      (key === 'arrowleft' || key === 'arrowright') &&
      !event.shiftKey &&
      hasTimelineClips
    ) {
      // CapCut dùng Ctrl + mũi tên; giữ cả mũi tên không để không đổi thói quen cũ.
      event.preventDefault();
      const direction = key === 'arrowleft' ? -1 : 1;
      handleTimelineSeek(safeTimelineTime + direction * keyboardFrameStepSeconds);
    } else if (hasAnyModifier || !hasTimelineClips) {
      return;
    } else if (key === 'q') {
      event.preventDefault();
      handleRemoveClipSide('left');
    } else if (key === 'w') {
      event.preventDefault();
      handleRemoveClipSide('right');
    } else if ((key === 'delete' || key === 'backspace') && selectedTimelineClip) {
      event.preventDefault();

      if (!isTrimTransactionActive) {
        handleDeleteSelectedClip();
      }
    } else if ((key === 'delete' || key === 'backspace') && selectedJoint?.transition) {
      event.preventDefault();
      handleTransitionChange(selectedJoint.leftClipId, null, false);
    }
  });

  const handleEditorKeyUp = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === ' ' && !isEditableKeyboardTarget(event.target) && !isModalOpen()) {
      event.preventDefault();
    }
  });

  useEffect(() => {
    const keyDownListener = (event: KeyboardEvent) => handleEditorKeyDown(event);
    const keyUpListener = (event: KeyboardEvent) => handleEditorKeyUp(event);

    window.addEventListener('keydown', keyDownListener);
    window.addEventListener('keyup', keyUpListener);
    return () => {
      window.removeEventListener('keydown', keyDownListener);
      window.removeEventListener('keyup', keyUpListener);
    };
  }, []);

  const firstMainClip = timelineTracks[0]?.clips.reduce<TimelineClip | null>(
    (first, clip) => (first === null || clip.start < first.start ? clip : first),
    null,
  );
  const originalCanvas = getOriginalCanvas(
    editorState.mediaItems.find((item) => item.id === firstMainClip?.mediaId) ?? null,
  );
  const usedMediaIds = new Set(getAllTimelineClips(timelineTracks).map((clip) => clip.mediaId));
  const shellStyle = {
    '--library-width': layout.isLibraryCollapsed ? '0px' : `${layout.libraryWidth}px`,
    '--timeline-height': `${layout.timelineHeight}px`,
  } as CSSProperties;

  return (
    <main className="editor-shell" style={shellStyle}>
      <DndContext
        sensors={sensors}
        onDragStart={handleDragStart}
        onDragCancel={handleDragCancel}
        onDragEnd={handleDragEnd}
      >
        <ToolRail activePanel={leftPanel} onSelectPanel={openLeftPanel} />
        <div className="editor-side-panel">
          {layout.isLibraryCollapsed ? null : leftPanel === 'text' ? (
            <TextPanel onAddText={handleAddText} />
          ) : leftPanel === 'transition' ? (
            <TransitionPanel joint={transitionTargetJoint} onSelect={handlePickTransition} />
          ) : (
            <MediaLibrary
              filter={leftPanel === 'audio' ? 'audio' : 'all'}
              mediaItems={editorState.mediaItems}
              activeMediaId={editorState.activeMediaId}
              usedMediaIds={usedMediaIds}
              libraryMessage={libraryMessage}
              fileInputRef={fileInputRef}
              onImport={handleImport}
              onSelect={handleLibrarySelect}
              onRemove={(id) => void handleRemove(id)}
              onPauseUpload={pauseUpload}
              onResumeUpload={handleResumeUpload}
              onPickFromProjects={
                libraryProjectId ? () => setIsProjectAssetPickerOpen(true) : undefined
              }
            />
          )}
        </div>
        <PanelResizer
          orientation="vertical"
          label="Đổi bề rộng thư viện"
          value={layout.libraryWidth}
          range={libraryWidthRange}
          direction={1}
          onChange={editorLayout.setLibraryWidth}
          collapse={{
            isCollapsed: layout.isLibraryCollapsed,
            onToggle: editorLayout.toggleLibrary,
          }}
        />
        <div className="editor-main">
          <header className="editor-topbar">
            <div className="editor-topbar-start">
              <ProjectMenu
                projectId={projectPersistence.projectId}
                projectName={projectPersistence.projectName}
                projects={projectPersistence.projects}
                onCreateProject={() => void projectPersistence.createNewProject()}
                onLoadProjects={projectPersistence.loadProjects}
                onOpenProject={projectPersistence.openProject}
                onRenameProject={projectPersistence.renameProject}
              />
              <ProjectSaveStatus
                state={projectPersistence.saveState}
                onReload={projectPersistence.reloadProject}
                onRetry={projectPersistence.retrySave}
              />
            </div>
            <div className="editor-topbar-center">
              <Tooltip title="Hoàn tác (Ctrl+Z)">
                <Button
                  className="topbar-tool-button"
                  type="text"
                  icon={<Undo2 size={18} />}
                  disabled={!canUndoTimeline}
                  aria-label="Hoàn tác"
                  aria-keyshortcuts="Control+Z Meta+Z"
                  onClick={handleUndoTimeline}
                />
              </Tooltip>
              <Tooltip title="Làm lại (Ctrl+Y)">
                <Button
                  className="topbar-tool-button"
                  type="text"
                  icon={<Redo2 size={18} />}
                  disabled={!canRedoTimeline}
                  aria-label="Làm lại"
                  aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
                  onClick={handleRedoTimeline}
                />
              </Tooltip>
            </div>
            <div className="editor-topbar-end">
              <ExportMenu
                projectId={projectPersistence.projectId}
                projectName={projectPersistence.projectName}
                hasClips={hasTimelineClips}
                canvas={canvas}
                durationSeconds={timelineDuration}
                onSave={projectPersistence.saveNow}
              />
            </div>
          </header>
          <div className="editor-workspace">
            <PreviewWorkspace
              activePlayerIndex={activePlayerIndex}
              canvas={canvas}
              background={background}
              originalCanvas={originalCanvas}
              firstPlayerRef={firstPreviewPlayerRef}
              isPlaying={isPlaying}
              isTimelineGap={isTimelineGap}
              isTimelineMode={previewControlMode === 'timeline' && timelinePosition !== null}
              mainTransform={mainClip ? getClipTransform(mainClip) : null}
              media={previewMedia}
              mediaItems={editorState.mediaItems}
              playbackError={playbackError}
              secondPlayerRef={secondPreviewPlayerRef}
              selection={previewSelection}
              stageRef={previewStageRef}
              target={previewTarget}
              timelineTime={safeTimelineTime}
              tracks={timelineTracks}
              transition={transitionPreview}
              onCanvasChange={(nextCanvas) => {
                // Khung tỉ lệ chỉ vẽ khi xem theo dòng thời gian; đổi tỉ lệ thì chuyển sang để thấy ngay.
                setCanvas(nextCanvas);
                showTimelineEdit();
              }}
              onBackgroundChange={(nextBackground) => {
                setBackground(nextBackground);
                showTimelineEdit();
              }}
              onTransformStart={handlePreviewTransformStart}
              onTransformChange={handlePreviewTransformChange}
              onTransformEnd={handlePreviewTransformEnd}
              onTransformCancel={handlePreviewTransformCancel}
              onClearSelection={handleClearSelection}
              editingTextClipId={editingTextClipId}
              onSelectClip={handleTimelineClipSelect}
              onTextEditStart={handleTextEditStart}
              onTextEditChange={handleTextEditChange}
              onTextEditFinish={handleTextEditFinish}
            />
            {selectedJoint ? (
              <TransitionProperties
                joint={selectedJoint}
                onChange={(transition, transient) =>
                  handleTransitionChange(selectedJoint.leftClipId, transition, transient)
                }
                onEditStart={() => {
                  pauseTimelinePlayback();
                  dispatch({ type: 'begin-timeline-trim', clipId: selectedJoint.leftClipId });
                }}
                onEditEnd={() => dispatch({ type: 'commit-timeline-trim' })}
                onApplyToAll={(transition) => {
                  pauseTimelinePlayback();
                  dispatch({ type: 'apply-transition-to-all', transition });
                }}
                onRemove={() => handleTransitionChange(selectedJoint.leftClipId, null, false)}
              />
            ) : selectedTimelineClip ? (
              <PropertiesPanel
                canvas={canvas}
                clip={selectedTimelineClip}
                media={
                  editorState.mediaItems.find((item) => item.id === selectedTimelineClip.mediaId) ??
                  null
                }
                onClipChange={handleClipChange}
                onClipEditStart={handleClipEditStart}
                onClipEditEnd={() => dispatch({ type: 'commit-timeline-trim' })}
              />
            ) : null}
          </div>
          <PanelResizer
            orientation="horizontal"
            label="Đổi chiều cao dòng thời gian"
            value={layout.timelineHeight}
            range={timelineHeightRange}
            direction={-1}
            onChange={editorLayout.setTimelineHeight}
          />
          <EditorTimeline
            tracks={timelineTracks}
            mediaItems={editorState.mediaItems}
            selectedClipId={selectedClipId}
            transitionJoints={transitionJoints}
            selectedJointClipId={selectedJoint?.leftClipId ?? null}
            onSelectJoint={handleSelectJoint}
            filmstripManager={filmstripFrameManager}
            currentTimelineTime={safeTimelineTime}
            zoomRequest={timelineZoomRequest}
            canCutAtPlayhead={timelineCutPosition !== null}
            canPlay={hasTimelineClips && !isTrimTransactionActive}
            canDeleteSelectedClip={selectedTimelineClip !== null && !isTrimTransactionActive}
            isPlaying={isPlaying}
            onDeleteLeft={() => handleRemoveClipSide('left')}
            onDeleteRight={() => handleRemoveClipSide('right')}
            onDeleteSelectedClip={handleDeleteSelectedClip}
            onDropMedia={handleDropMedia}
            onMoveClip={handleMoveClip}
            onSeek={handleTimelineSeek}
            onScrubStart={handleTimelineScrubStart}
            onScrubMove={handleTimelineScrubMove}
            onScrubEnd={handleTimelineScrubEnd}
            onScrubCancel={handleTimelineScrubCancel}
            onSelectClip={handleTimelineClipSelect}
            onClearSelection={handleClearSelection}
            onSplitAtPlayhead={handleSplitAtPlayhead}
            onTrimCancel={handleTimelineTrimCancel}
            onTrimCommit={handleTimelineTrimCommit}
            onTrimClip={handleTimelineClipTrim}
            onTrimStart={handleTimelineTrimStart}
            onTogglePlayback={handleToggleTimelinePlayback}
            onToggleTrackMute={handleToggleTrackMute}
            onToggleFullscreen={handleToggleFullscreen}
            onZoomChange={(pixelsPerSecond) => {
              if (projectPersistence.projectId) {
                writeTimelineZoom(projectPersistence.projectId, pixelsPerSecond);
              }
            }}
          />
        </div>

        {libraryProjectId ? (
          <ProjectAssetPicker
            open={isProjectAssetPickerOpen}
            projectId={libraryProjectId}
            onClose={() => setIsProjectAssetPickerOpen(false)}
            onAdded={(assets) => {
              registerLibraryAssets(assets);
              setLibraryMessage(`Đã thêm ${assets.length} tệp từ dự án khác.`);
            }}
          />
        ) : null}

        <DragOverlay adjustScale={false}>
          <EditorDragOverlay
            dragData={activeDragData}
            filmstripManager={filmstripFrameManager}
            mediaItems={editorState.mediaItems}
            selectedClipId={selectedClipId}
            timelineClips={getAllTimelineClips(timelineTracks)}
          />
        </DragOverlay>
      </DndContext>
    </main>
  );
}
