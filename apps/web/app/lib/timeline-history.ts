import type { TimelineClip, TimelineClipTransform, TimelineTextStyle } from './timeline';
import { createTimelineTracks, type TimelineTrack } from './timeline-tracks';

export interface TimelineHistorySnapshot {
  tracks: TimelineTrack[];
  selectedClipId: string | null;
}

export interface TimelineHistoryState {
  past: TimelineHistorySnapshot[];
  present: TimelineHistorySnapshot;
  future: TimelineHistorySnapshot[];
  trimTransactionStart: TimelineHistorySnapshot | null;
}

export const timelineHistoryLimit = 50;

function cloneTimelineSnapshot(snapshot: TimelineHistorySnapshot): TimelineHistorySnapshot {
  return {
    tracks: snapshot.tracks.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => ({ ...clip })),
    })),
    selectedClipId: snapshot.selectedClipId,
  };
}

function transformsEqual(
  left: TimelineClipTransform | undefined,
  right: TimelineClipTransform | undefined,
): boolean {
  return (
    left === right ||
    (left !== undefined &&
      right !== undefined &&
      left.scale === right.scale &&
      left.x === right.x &&
      left.y === right.y &&
      left.rotation === right.rotation &&
      left.flipX === right.flipX &&
      left.flipY === right.flipY &&
      left.opacity === right.opacity)
  );
}

const textStyleKeys: readonly (keyof TimelineTextStyle)[] = [
  'content',
  'size',
  'color',
  'bold',
  'font',
  'italic',
  'underline',
  'align',
  'textCase',
  'lineHeight',
  'strokeColor',
  'strokeWidth',
  'backgroundColor',
  'shadow',
];

function textStylesEqual(
  left: TimelineTextStyle | undefined,
  right: TimelineTextStyle | undefined,
): boolean {
  return (
    left === right ||
    (left !== undefined &&
      right !== undefined &&
      textStyleKeys.every((key) => left[key] === right[key]))
  );
}

function transitionsEqual(
  left: TimelineClip['transition'],
  right: TimelineClip['transition'],
): boolean {
  return (
    left === right ||
    (left !== undefined &&
      right !== undefined &&
      left.type === right.type &&
      left.duration === right.duration)
  );
}

function timelineClipsEqual(left: TimelineClip[], right: TimelineClip[]): boolean {
  return (
    left.length === right.length &&
    left.every((clip, index) => {
      const otherClip = right[index];

      return (
        otherClip !== undefined &&
        clip.id === otherClip.id &&
        clip.mediaId === otherClip.mediaId &&
        clip.kind === otherClip.kind &&
        clip.start === otherClip.start &&
        clip.trimStart === otherClip.trimStart &&
        clip.trimEnd === otherClip.trimEnd &&
        clip.speed === otherClip.speed &&
        transformsEqual(clip.transform, otherClip.transform) &&
        textStylesEqual(clip.text, otherClip.text) &&
        clip.volume === otherClip.volume &&
        clip.fadeIn === otherClip.fadeIn &&
        clip.fadeOut === otherClip.fadeOut &&
        transitionsEqual(clip.transition, otherClip.transition)
      );
    })
  );
}

function timelineTracksEqual(left: TimelineTrack[], right: TimelineTrack[]): boolean {
  return (
    left.length === right.length &&
    left.every((track, index) => {
      const otherTrack = right[index];

      return (
        otherTrack !== undefined &&
        track.id === otherTrack.id &&
        track.kind === otherTrack.kind &&
        track.muted === otherTrack.muted &&
        timelineClipsEqual(track.clips, otherTrack.clips)
      );
    })
  );
}

function appendPastSnapshot(
  past: TimelineHistorySnapshot[],
  snapshot: TimelineHistorySnapshot,
): TimelineHistorySnapshot[] {
  return [...past, cloneTimelineSnapshot(snapshot)].slice(-timelineHistoryLimit);
}

export function createTimelineHistoryState(
  snapshot: TimelineHistorySnapshot = { tracks: createTimelineTracks(), selectedClipId: null },
): TimelineHistoryState {
  return {
    past: [],
    present: cloneTimelineSnapshot(snapshot),
    future: [],
    trimTransactionStart: null,
  };
}

export function commitTimelineEdit(
  state: TimelineHistoryState,
  snapshot: TimelineHistorySnapshot,
): TimelineHistoryState {
  if (state.trimTransactionStart) {
    return state;
  }

  if (timelineTracksEqual(state.present.tracks, snapshot.tracks)) {
    return state.present.selectedClipId === snapshot.selectedClipId
      ? state
      : { ...state, present: cloneTimelineSnapshot(snapshot) };
  }

  return {
    past: appendPastSnapshot(state.past, state.present),
    present: cloneTimelineSnapshot(snapshot),
    future: [],
    trimTransactionStart: null,
  };
}

export function undoTimelineEdit(state: TimelineHistoryState): TimelineHistoryState {
  const previous = state.past.at(-1);

  if (!previous || state.trimTransactionStart) {
    return state;
  }

  return {
    past: state.past.slice(0, -1),
    present: cloneTimelineSnapshot(previous),
    future: [cloneTimelineSnapshot(state.present), ...state.future],
    trimTransactionStart: null,
  };
}

export function redoTimelineEdit(state: TimelineHistoryState): TimelineHistoryState {
  const next = state.future[0];

  if (!next || state.trimTransactionStart) {
    return state;
  }

  return {
    past: appendPastSnapshot(state.past, state.present),
    present: cloneTimelineSnapshot(next),
    future: state.future.slice(1),
    trimTransactionStart: null,
  };
}

export function setTimelineHistorySelection(
  state: TimelineHistoryState,
  selectedClipId: string | null,
): TimelineHistoryState {
  if (state.present.selectedClipId === selectedClipId) {
    return state;
  }

  return {
    ...state,
    present: {
      ...state.present,
      selectedClipId,
    },
  };
}

export function beginTimelineTrimTransaction(
  state: TimelineHistoryState,
  selectedClipId: string,
): TimelineHistoryState {
  if (state.trimTransactionStart) {
    return state;
  }

  const present = {
    ...state.present,
    selectedClipId,
  };

  return {
    ...state,
    present,
    trimTransactionStart: cloneTimelineSnapshot(present),
  };
}

export function updateTimelineTrimTransaction(
  state: TimelineHistoryState,
  snapshot: TimelineHistorySnapshot,
): TimelineHistoryState {
  if (!state.trimTransactionStart) {
    return state;
  }

  if (
    timelineTracksEqual(state.present.tracks, snapshot.tracks) &&
    state.present.selectedClipId === snapshot.selectedClipId
  ) {
    return state;
  }

  return {
    ...state,
    present: cloneTimelineSnapshot(snapshot),
  };
}

export function commitTimelineTrimTransaction(state: TimelineHistoryState): TimelineHistoryState {
  const transactionStart = state.trimTransactionStart;

  if (!transactionStart) {
    return state;
  }

  if (timelineTracksEqual(transactionStart.tracks, state.present.tracks)) {
    return {
      ...state,
      trimTransactionStart: null,
    };
  }

  return {
    past: appendPastSnapshot(state.past, transactionStart),
    present: state.present,
    future: [],
    trimTransactionStart: null,
  };
}

export function cancelTimelineTrimTransaction(state: TimelineHistoryState): TimelineHistoryState {
  if (!state.trimTransactionStart) {
    return state;
  }

  return {
    ...state,
    present: cloneTimelineSnapshot(state.trimTransactionStart),
    trimTransactionStart: null,
  };
}

export function clearTimelineHistory(state: TimelineHistoryState): TimelineHistoryState {
  if (state.past.length === 0 && state.future.length === 0 && !state.trimTransactionStart) {
    return state;
  }

  return {
    past: [],
    present: state.present,
    future: [],
    trimTransactionStart: null,
  };
}
