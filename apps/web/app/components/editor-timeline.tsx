import { useDndMonitor, type DragMoveEvent, type DragStartEvent } from '@dnd-kit/core';
import { Button, Slider, Tooltip } from 'antd';
import {
  ArrowLeftToLine,
  ArrowRightToLine,
  Maximize,
  Pause,
  Play,
  Plus,
  Scissors,
  Trash2,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { TimelinePlayhead } from './timeline-playhead';
import { TimelineRuler } from './timeline-ruler';
import { TimelineTrackClip } from './timeline-track-clip';
import { TimelineTransitionJointButton } from './timeline-transition-joint';
import { readEditorDragData } from '../lib/editor-dnd';
import type { FilmstripFrameManager } from '../lib/filmstrip-frame-manager';
import type { LocalMediaItem } from '../lib/local-media';
import {
  clampTimelinePixelsPerSecond,
  formatTimelineTime,
  getTimelineClipDuration,
  getTimelineContentXFromTime,
  getTimelineFitPixelsPerSecond,
  getTimelineTimeFromContentX,
  getTimelineZoomRange,
  timelineEndPaddingPixels,
  type TimelineClip,
  type TimelineTrimEdge,
  type TimelineZoomRange,
} from '../lib/timeline';
import {
  resolveTimelineDrop,
  toTimelineDropTarget,
  type TimelineDragSubject,
  type TimelineDropPreview,
} from '../lib/timeline-drop';
import {
  defaultImageClipDuration,
  findTimelineClip,
  getAllTimelineClips,
  getTimelineMoveSnapTargets,
  getTimelineTracksDuration,
  getTimelineTrimSnapTargets,
  isAudioTimelineTrack,
  type TimelineDropTarget,
  type TimelineTrack,
  type TimelineTransitionJoint,
} from '../lib/timeline-tracks';

// Mức zoom áp dụng khi mở dự án: null là vừa khung; version tăng mỗi lần mở để áp lại.
export interface TimelineZoomRequest {
  version: number;
  pixelsPerSecond: number | null;
}

interface EditorTimelineProps {
  tracks: TimelineTrack[];
  mediaItems: LocalMediaItem[];
  selectedClipId: string | null;
  transitionJoints: TimelineTransitionJoint[];
  selectedJointClipId: string | null;
  onSelectJoint: (leftClipId: string) => void;
  filmstripManager: FilmstripFrameManager;
  currentTimelineTime: number;
  zoomRequest: TimelineZoomRequest;
  canCutAtPlayhead: boolean;
  canPlay: boolean;
  canDeleteSelectedClip: boolean;
  isPlaying: boolean;
  onDeleteLeft: () => void;
  onDeleteRight: () => void;
  onDeleteSelectedClip: () => void;
  onDropMedia: (mediaId: string, target: TimelineDropTarget) => void;
  onMoveClip: (clipId: string, target: TimelineDropTarget) => void;
  onSeek: (time: number) => void;
  onScrubStart: () => void;
  onScrubMove: (time: number) => void;
  onScrubEnd: (time: number) => void;
  onScrubCancel: () => void;
  onSelectClip: (clip: TimelineClip) => void;
  onClearSelection: () => void;
  onSplitAtPlayhead: () => void;
  onTrimCancel: () => void;
  onTrimCommit: () => void;
  onTrimClip: (
    clipId: string,
    edge: TimelineTrimEdge,
    requestedSourceTime: number,
    mediaDuration: number,
  ) => void;
  onTrimStart: (clip: TimelineClip) => void;
  onTogglePlayback: () => void;
  onToggleTrackMute: (trackId: string) => void;
  onToggleFullscreen: () => void;
  onZoomChange: (pixelsPerSecond: number) => void;
}

interface TimelineDragSession {
  type: 'media' | 'timeline-clip';
  id: string;
  subject: TimelineDragSubject;
  activatorX: number;
  activatorY: number;
}

interface PendingZoomScroll {
  anchorTime: number;
  anchorViewportX: number;
}

const emptyTimelineDuration = 25;
const zoomSliderSteps = 1000;
const zoomButtonFactor = 1.5;
const wheelZoomSensitivity = 0.002;
const playbackFollowMargin = 48;
const dropSnapThresholdPixels = 8;

function TimelineToolButton({
  label,
  shortcutLabel,
  keyShortcuts,
  disabled,
  onClick,
  children,
}: {
  label: string;
  shortcutLabel?: string;
  keyShortcuts?: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip title={shortcutLabel ? `${label} (${shortcutLabel})` : label}>
      <Button
        className="timeline-tool-button"
        type="text"
        icon={children}
        disabled={disabled}
        aria-label={label}
        aria-keyshortcuts={keyShortcuts}
        onClick={onClick}
      />
    </Tooltip>
  );
}

function getContentScrollOrigin(scrollRoot: HTMLDivElement, content: HTMLDivElement): number {
  return (
    content.getBoundingClientRect().left -
    scrollRoot.getBoundingClientRect().left +
    scrollRoot.scrollLeft
  );
}

function getZoomSliderValue(pixelsPerSecond: number, range: TimelineZoomRange): number {
  const logarithmicSpan = Math.log(range.maximum) - Math.log(range.minimum);

  if (logarithmicSpan <= 0) {
    return zoomSliderSteps;
  }

  const ratio = (Math.log(pixelsPerSecond) - Math.log(range.minimum)) / logarithmicSpan;
  return Math.round(Math.min(Math.max(ratio, 0), 1) * zoomSliderSteps);
}

function getZoomFromSliderValue(value: number, range: TimelineZoomRange): number {
  const ratio = value / zoomSliderSteps;
  return Math.exp(
    Math.log(range.minimum) + ratio * (Math.log(range.maximum) - Math.log(range.minimum)),
  );
}

export function EditorTimeline({
  tracks,
  mediaItems,
  selectedClipId,
  transitionJoints,
  selectedJointClipId,
  onSelectJoint,
  filmstripManager,
  currentTimelineTime,
  zoomRequest,
  canCutAtPlayhead,
  canPlay,
  canDeleteSelectedClip,
  isPlaying,
  onDeleteLeft,
  onDeleteRight,
  onDeleteSelectedClip,
  onDropMedia,
  onMoveClip,
  onSeek,
  onScrubStart,
  onScrubMove,
  onScrubEnd,
  onScrubCancel,
  onSelectClip,
  onClearSelection,
  onSplitAtPlayhead,
  onTrimCancel,
  onTrimCommit,
  onTrimClip,
  onTrimStart,
  onTogglePlayback,
  onToggleTrackMute,
  onToggleFullscreen,
  onZoomChange,
}: EditorTimelineProps) {
  const [dropPreview, setDropPreview] = useState<TimelineDropPreview | null>(null);
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);
  const [availableWidth, setAvailableWidth] = useState(0);
  const [zoomPixelsPerSecond, setZoomPixelsPerSecond] = useState<number | null>(null);
  const [appliedZoomRequestVersion, setAppliedZoomRequestVersion] = useState(zoomRequest.version);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const scrollContentRef = useRef<HTMLDivElement>(null);
  const trackHeadersRef = useRef<HTMLDivElement>(null);
  const newTrackZoneRef = useRef<HTMLDivElement>(null);
  const laneElementsRef = useRef(new Map<string, HTMLDivElement>());
  const dragSessionRef = useRef<TimelineDragSession | null>(null);
  const pendingZoomScrollRef = useRef<PendingZoomScroll | null>(null);
  const mediaById = useMemo(
    () => new Map(mediaItems.map((media) => [media.id, media])),
    [mediaItems],
  );
  const attachScrollArea = useCallback((element: HTMLDivElement | null) => {
    scrollAreaRef.current = element;
    setScrollRoot(element);
  }, []);
  const timelineDuration = getTimelineTracksDuration(tracks);
  const hasClips = getAllTimelineClips(tracks).length > 0;
  // Như CapCut: track hình cao nhất vẽ trên cùng, track chính ở dưới, các track âm thanh nằm dưới cùng.
  const indexedTracks = tracks.map((track, index) => ({ track, index }));
  const displayTracks = [
    ...indexedTracks.filter(({ track }) => !isAudioTimelineTrack(track)).reverse(),
    ...indexedTracks.filter(({ track }) => isAudioTimelineTrack(track)),
  ];
  const fitPixelsPerSecond = getTimelineFitPixelsPerSecond(
    hasClips ? timelineDuration : emptyTimelineDuration,
    availableWidth,
  );
  const zoomRange = getTimelineZoomRange(fitPixelsPerSecond);

  // Mở dự án thì áp mức zoom đã nhớ (hoặc vừa khung); thả/cắt/xóa clip giữ nguyên mức người dùng chọn.
  if (appliedZoomRequestVersion !== zoomRequest.version) {
    setAppliedZoomRequestVersion(zoomRequest.version);
    setZoomPixelsPerSecond(zoomRequest.pixelsPerSecond);
  }

  // Không kẹp lúc vẽ: khoảng zoom đổi theo độ dài timeline, kẹp ở đây làm clip co giãn khi đang cắt mép.
  const pixelsPerSecond = hasClips
    ? (zoomPixelsPerSecond ?? fitPixelsPerSecond)
    : fitPixelsPerSecond;
  const contentWidth = Math.max(
    availableWidth,
    timelineDuration * pixelsPerSecond + timelineEndPaddingPixels,
  );
  const playheadX = getTimelineContentXFromTime(
    currentTimelineTime,
    timelineDuration,
    pixelsPerSecond,
  );

  useEffect(() => {
    if (!scrollRoot || typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        setAvailableWidth(entry.contentRect.width);
      }
    });

    observer.observe(scrollRoot);
    return () => observer.disconnect();
  }, [scrollRoot]);

  useLayoutEffect(() => {
    const pendingScroll = pendingZoomScrollRef.current;
    const scrollArea = scrollAreaRef.current;
    const content = scrollContentRef.current;

    if (!pendingScroll || !scrollArea || !content) {
      return;
    }

    pendingZoomScrollRef.current = null;
    scrollArea.scrollLeft =
      getContentScrollOrigin(scrollArea, content) +
      pendingScroll.anchorTime * pixelsPerSecond -
      pendingScroll.anchorViewportX;
  }, [pixelsPerSecond]);

  useLayoutEffect(() => {
    if (scrollAreaRef.current) {
      scrollAreaRef.current.scrollLeft = 0;
    }
  }, [zoomRequest.version]);

  useEffect(() => {
    const scrollArea = scrollAreaRef.current;
    const content = scrollContentRef.current;

    if (!isPlaying || !scrollArea || !content) {
      return;
    }

    const playheadScrollX = getContentScrollOrigin(scrollArea, content) + playheadX;
    const visibleStart = scrollArea.scrollLeft;
    const visibleEnd = visibleStart + scrollArea.clientWidth;

    // Lật trang như CapCut: playhead sắp ra khỏi màn hình thì cuộn để nó quay về gần mép trái.
    if (playheadScrollX > visibleEnd - playbackFollowMargin || playheadScrollX < visibleStart) {
      scrollArea.scrollLeft = Math.max(0, playheadScrollX - playbackFollowMargin);
    }
  }, [isPlaying, playheadX]);

  const getContentXAtClientX = (clientX: number): number => {
    const content = scrollContentRef.current;
    return content ? clientX - content.getBoundingClientRect().left : 0;
  };

  const getTimeAtClientX = (clientX: number): number =>
    getTimelineTimeFromContentX(getContentXAtClientX(clientX), timelineDuration, pixelsPerSecond);

  const applyZoom = (requestedPixelsPerSecond: number, anchorClientX?: number) => {
    const scrollArea = scrollAreaRef.current;
    const content = scrollContentRef.current;

    if (!hasClips || !scrollArea || !content) {
      return;
    }

    const nextPixelsPerSecond = clampTimelinePixelsPerSecond(requestedPixelsPerSecond, zoomRange);
    const viewportRectangle = scrollArea.getBoundingClientRect();
    const playheadClientX = content.getBoundingClientRect().left + playheadX;
    const playheadIsVisible =
      playheadClientX >= viewportRectangle.left && playheadClientX <= viewportRectangle.right;
    // Giữ điểm dưới chuột (khi lăn) hoặc playhead (khi bấm nút) đứng yên trên màn hình lúc zoom.
    const resolvedAnchorClientX =
      anchorClientX ??
      (playheadIsVisible ? playheadClientX : viewportRectangle.left + viewportRectangle.width / 2);

    pendingZoomScrollRef.current = {
      anchorTime: getContentXAtClientX(resolvedAnchorClientX) / pixelsPerSecond,
      anchorViewportX: resolvedAnchorClientX - viewportRectangle.left,
    };
    setZoomPixelsPerSecond(nextPixelsPerSecond);
    onZoomChange(nextPixelsPerSecond);
  };

  const handleZoomWheel = useEffectEvent((event: WheelEvent) => {
    if (!event.ctrlKey && !event.metaKey) {
      return;
    }

    event.preventDefault();
    applyZoom(pixelsPerSecond * Math.exp(-event.deltaY * wheelZoomSensitivity), event.clientX);
  });

  useEffect(() => {
    if (!scrollRoot) {
      return;
    }

    const listener = (event: WheelEvent) => handleZoomWheel(event);
    scrollRoot.addEventListener('wheel', listener, { passive: false });
    return () => scrollRoot.removeEventListener('wheel', listener);
  }, [scrollRoot]);

  const handleTimelineClick = (event: MouseEvent<HTMLDivElement>) => {
    const isRulerClick =
      event.target instanceof Element && event.target.closest('.timeline-ruler') !== null;

    if (timelineDuration > 0 && !isRulerClick) {
      onSeek(getTimeAtClientX(event.clientX));
    }

    if (
      !isRulerClick &&
      event.target instanceof Element &&
      !event.target.closest('.timeline-clip')
    ) {
      onClearSelection();
    }
  };

  const getTrimSnapTargets = (clipId: string, edge: TimelineTrimEdge) =>
    getTimelineTrimSnapTargets(tracks, clipId, edge, currentTimelineTime);

  const attachLane = (trackId: string) => (element: HTMLDivElement | null) => {
    if (element) {
      laneElementsRef.current.set(trackId, element);
    } else {
      laneElementsRef.current.delete(trackId);
    }
  };

  const resolveDropAt = (session: TimelineDragSession, clientX: number, clientY: number) => {
    const scrollArea = scrollAreaRef.current;
    const newTrackZone = newTrackZoneRef.current;

    if (!scrollArea || !newTrackZone) {
      return null;
    }

    const area = scrollArea.getBoundingClientRect();

    if (
      clientX < area.left ||
      clientX > area.right ||
      clientY < area.top ||
      clientY > area.bottom
    ) {
      return null;
    }

    return resolveTimelineDrop({
      tracks,
      lanes: [...laneElementsRef.current].map(([trackId, element]) => {
        const lane = element.getBoundingClientRect();
        return { trackId, top: lane.top, bottom: lane.bottom };
      }),
      newTrackZoneBottom: newTrackZone.getBoundingClientRect().bottom,
      pointerTime: getContentXAtClientX(clientX) / pixelsPerSecond,
      pointerY: clientY,
      subject: session.subject,
      snapTargets: getTimelineMoveSnapTargets(
        tracks,
        session.type === 'timeline-clip' ? session.id : null,
        currentTimelineTime,
      ),
      snapThresholdSeconds: dropSnapThresholdPixels / pixelsPerSecond,
    });
  };

  const getDragPointer = (event: DragMoveEvent) => {
    const session = dragSessionRef.current;
    return session
      ? { x: session.activatorX + event.delta.x, y: session.activatorY + event.delta.y }
      : null;
  };

  const startDragSession = (event: DragStartEvent) => {
    const data = readEditorDragData(event.active.data.current);
    const activator = event.activatorEvent;

    if (!data || !(activator instanceof MouseEvent)) {
      return;
    }

    if (data.type === 'media') {
      const media = mediaItems.find((item) => item.id === data.mediaId);
      const duration = media?.kind === 'image' ? defaultImageClipDuration : media?.duration;

      if (!duration) {
        return;
      }

      dragSessionRef.current = {
        type: 'media',
        id: data.mediaId,
        subject: { clipId: null, duration, grabOffset: 0, isAudio: media?.kind === 'audio' },
        activatorX: activator.clientX,
        activatorY: activator.clientY,
      };
      return;
    }

    const clip = findTimelineClip(tracks, data.clipId)?.clip;

    if (clip) {
      dragSessionRef.current = {
        type: 'timeline-clip',
        id: clip.id,
        subject: {
          clipId: clip.id,
          duration: getTimelineClipDuration(clip),
          grabOffset: getContentXAtClientX(activator.clientX) / pixelsPerSecond - clip.start,
          isAudio: clip.kind === 'audio',
        },
        activatorX: activator.clientX,
        activatorY: activator.clientY,
      };
    }
  };

  const finishDragSession = (event: DragMoveEvent) => {
    const session = dragSessionRef.current;
    const pointer = getDragPointer(event);
    dragSessionRef.current = null;
    setDropPreview(null);

    const preview = session && pointer ? resolveDropAt(session, pointer.x, pointer.y) : null;

    if (!session || !preview) {
      return;
    }

    if (session.type === 'media') {
      onDropMedia(session.id, toTimelineDropTarget(preview));
    } else {
      onMoveClip(session.id, toTimelineDropTarget(preview));
    }
  };

  useDndMonitor({
    onDragStart: startDragSession,
    onDragMove: (event) => {
      const session = dragSessionRef.current;
      const pointer = getDragPointer(event);
      setDropPreview(session && pointer ? resolveDropAt(session, pointer.x, pointer.y) : null);
    },
    onDragEnd: finishDragSession,
    onDragCancel: () => {
      dragSessionRef.current = null;
      setDropPreview(null);
    },
  });

  const renderDropGhost = (start: number, duration: number, createsTrack: boolean) => (
    <span
      className={`timeline-drop-ghost${createsTrack ? ' timeline-drop-ghost-new-track' : ''}`}
      style={{ left: start * pixelsPerSecond, width: duration * pixelsPerSecond }}
      aria-hidden="true"
    >
      {createsTrack ? 'Track mới' : null}
    </span>
  );

  return (
    <section className="timeline-shell" aria-label="Dòng thời gian">
      <div className="timeline-toolbar-shell">
        <div className="timeline-tool-group">
          <TimelineToolButton
            label="Tách tại playhead"
            shortcutLabel="Ctrl+B"
            keyShortcuts="Control+B Meta+B"
            disabled={!canCutAtPlayhead}
            onClick={onSplitAtPlayhead}
          >
            <Scissors size={16} />
          </TimelineToolButton>
          <TimelineToolButton
            label="Xóa phần bên trái playhead"
            shortcutLabel="Q"
            keyShortcuts="Q"
            disabled={!canCutAtPlayhead}
            onClick={onDeleteLeft}
          >
            <ArrowLeftToLine size={16} />
          </TimelineToolButton>
          <TimelineToolButton
            label="Xóa phần bên phải playhead"
            shortcutLabel="W"
            keyShortcuts="W"
            disabled={!canCutAtPlayhead}
            onClick={onDeleteRight}
          >
            <ArrowRightToLine size={16} />
          </TimelineToolButton>
          <TimelineToolButton
            label="Xóa clip đang chọn"
            shortcutLabel="Delete"
            keyShortcuts="Delete Backspace"
            disabled={!canDeleteSelectedClip}
            onClick={onDeleteSelectedClip}
          >
            <Trash2 size={16} />
          </TimelineToolButton>
        </div>

        <div className="timeline-transport">
          <Tooltip title={`${isPlaying ? 'Tạm dừng' : 'Phát'} (Space)`}>
            <Button
              className={`timeline-play-button${isPlaying ? ' timeline-play-button-active' : ''}`}
              shape="circle"
              icon={
                isPlaying ? (
                  <Pause size={14} fill="currentColor" />
                ) : (
                  <Play size={14} fill="currentColor" />
                )
              }
              disabled={!canPlay}
              aria-pressed={isPlaying}
              aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
              aria-keyshortcuts="Space"
              onClick={onTogglePlayback}
            />
          </Tooltip>
          <span className="timeline-time">
            <strong>{formatTimelineTime(currentTimelineTime)}</strong>
            <span aria-hidden="true">|</span>
            {formatTimelineTime(timelineDuration)}
          </span>
        </div>

        <div className="timeline-zoom-group">
          <TimelineToolButton label="Toàn màn hình" disabled={false} onClick={onToggleFullscreen}>
            <Maximize size={16} />
          </TimelineToolButton>
          <TimelineToolButton
            label="Thu nhỏ"
            shortcutLabel="Ctrl+lăn chuột"
            disabled={!hasClips || pixelsPerSecond <= zoomRange.minimum}
            onClick={() => applyZoom(pixelsPerSecond / zoomButtonFactor)}
          >
            <ZoomOut size={16} />
          </TimelineToolButton>
          <Slider
            className="timeline-zoom-slider"
            min={0}
            max={zoomSliderSteps}
            step={1}
            value={getZoomSliderValue(pixelsPerSecond, zoomRange)}
            disabled={!hasClips}
            tooltip={{ open: false }}
            ariaLabelForHandle="Mức thu phóng dòng thời gian"
            onChange={(value) => applyZoom(getZoomFromSliderValue(value, zoomRange))}
          />
          <TimelineToolButton
            label="Phóng to"
            shortcutLabel="Ctrl+lăn chuột"
            disabled={!hasClips || pixelsPerSecond >= zoomRange.maximum}
            onClick={() => applyZoom(pixelsPerSecond * zoomButtonFactor)}
          >
            <ZoomIn size={16} />
          </TimelineToolButton>
        </div>
      </div>

      <div className="timeline-content-shell">
        <div className="timeline-track-headers">
          <div className="timeline-track-headers-ruler" aria-hidden="true" />
          <div ref={trackHeadersRef} className="timeline-track-headers-rows">
            <div className="timeline-new-track-header" aria-hidden="true" />
            {displayTracks.map(({ track, index }) => (
              <div
                key={track.id}
                className={`timeline-track-header${index === 0 ? ' timeline-track-header-main' : ''}${
                  isAudioTimelineTrack(track) ? ' timeline-track-header-audio' : ''
                }`}
              >
                <Button
                  className={`timeline-track-mute${track.muted ? ' timeline-track-mute-active' : ''}`}
                  type="text"
                  size="small"
                  icon={track.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                  aria-pressed={track.muted}
                  aria-label={track.muted ? 'Bật tiếng track' : 'Tắt tiếng track'}
                  title={track.muted ? 'Bật tiếng track' : 'Tắt tiếng track'}
                  onClick={() => onToggleTrackMute(track.id)}
                />
              </div>
            ))}
            <div className="timeline-new-audio-track-header" aria-hidden="true" />
          </div>
        </div>
        <div
          ref={attachScrollArea}
          className="timeline-scroll-area"
          onScroll={(event) => {
            if (trackHeadersRef.current) {
              trackHeadersRef.current.scrollTop = event.currentTarget.scrollTop;
            }
          }}
        >
          <div
            ref={scrollContentRef}
            className="timeline-scroll-content"
            style={{ width: contentWidth }}
            onClick={handleTimelineClick}
          >
            <TimelineRuler
              contentWidth={contentWidth}
              pixelsPerSecond={pixelsPerSecond}
              canScrub={timelineDuration > 0}
              onScrubStart={onScrubStart}
              onScrubMove={(clientX) => onScrubMove(getTimeAtClientX(clientX))}
              onScrubEnd={(clientX) => onScrubEnd(getTimeAtClientX(clientX))}
              onScrubCancel={onScrubCancel}
            />
            <div
              ref={newTrackZoneRef}
              className={`timeline-new-track-zone${dropPreview?.kind === 'new-track' ? ' timeline-new-track-zone-over' : ''}`}
            >
              {dropPreview?.kind === 'new-track'
                ? renderDropGhost(dropPreview.start, dropPreview.duration, false)
                : null}
            </div>
            {displayTracks.map(({ track, index }) => (
              <div
                key={track.id}
                ref={attachLane(track.id)}
                className={`timeline-lane${index === 0 ? ' timeline-lane-main' : ''}${
                  isAudioTimelineTrack(track) ? ' timeline-lane-audio' : ''
                }${
                  dropPreview?.kind === 'track' && dropPreview.trackId === track.id
                    ? ' timeline-lane-over'
                    : ''
                }`}
              >
                {track.clips.map((clip) => {
                  const media = mediaById.get(clip.mediaId) ?? null;

                  return media || clip.kind === 'text' ? (
                    <TimelineTrackClip
                      key={clip.id}
                      clip={clip}
                      media={media}
                      filmstripManager={filmstripManager}
                      isSelected={clip.id === selectedClipId}
                      pixelsPerSecond={pixelsPerSecond}
                      scrollRoot={scrollRoot}
                      getSnapTargets={(edge) => getTrimSnapTargets(clip.id, edge)}
                      onSelect={onSelectClip}
                      onTrimCancel={onTrimCancel}
                      onTrimCommit={onTrimCommit}
                      onTrim={onTrimClip}
                      onTrimStart={onTrimStart}
                    />
                  ) : null;
                })}
                {index === 0
                  ? transitionJoints.map((joint) => (
                      <TimelineTransitionJointButton
                        key={joint.leftClipId}
                        joint={joint}
                        pixelsPerSecond={pixelsPerSecond}
                        isSelected={joint.leftClipId === selectedJointClipId}
                        onSelect={onSelectJoint}
                      />
                    ))
                  : null}
                {index === 0 && !hasClips ? (
                  <div className="empty-video-track">
                    <Plus size={14} aria-hidden="true" />
                    <div>
                      <strong>Kéo video hoặc ảnh từ Thư viện xuống đây để bắt đầu.</strong>
                      <p>Thả lên phía trên để tạo track phủ.</p>
                    </div>
                  </div>
                ) : null}
                {index === 0 && dropPreview?.kind === 'main' ? (
                  <span
                    className="timeline-drop-indicator"
                    style={{ left: dropPreview.time * pixelsPerSecond }}
                    aria-hidden="true"
                  />
                ) : null}
                {dropPreview?.kind === 'track' && dropPreview.trackId === track.id
                  ? renderDropGhost(
                      dropPreview.start,
                      dropPreview.duration,
                      dropPreview.createsTrack,
                    )
                  : null}
              </div>
            ))}
            {/* Vùng thả nhạc: thả nhạc ngoài track âm thanh có sẵn thì tạo track âm thanh mới ở đây. */}
            <div
              className={`timeline-new-track-zone timeline-new-audio-track-zone${
                dropPreview?.kind === 'new-audio-track' ? ' timeline-new-track-zone-over' : ''
              }`}
            >
              {dropPreview?.kind === 'new-audio-track'
                ? renderDropGhost(dropPreview.start, dropPreview.duration, false)
                : null}
            </div>
            {hasClips ? (
              <TimelinePlayhead
                currentTime={currentTimelineTime}
                positionX={playheadX}
                onScrubStart={onScrubStart}
                onScrubMove={(clientX) => onScrubMove(getTimeAtClientX(clientX))}
                onScrubEnd={(clientX) => onScrubEnd(getTimeAtClientX(clientX))}
                onScrubCancel={onScrubCancel}
              />
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
