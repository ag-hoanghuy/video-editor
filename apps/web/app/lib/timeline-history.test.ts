import { describe, expect, it } from 'vitest';
import {
  beginTimelineTrimTransaction,
  cancelTimelineTrimTransaction,
  clearTimelineHistory,
  commitTimelineEdit,
  commitTimelineTrimTransaction,
  createTimelineHistoryState,
  redoTimelineEdit,
  setTimelineHistorySelection,
  timelineHistoryLimit,
  undoTimelineEdit,
  updateTimelineTrimTransaction,
  type TimelineHistorySnapshot,
} from './timeline-history';
import type { TimelineClip } from './timeline';
import {
  deleteTimelineTrackClip,
  mainTimelineTrackId,
  splitTimelineTrackClip,
  type TimelineTrack,
} from './timeline-tracks';

const clipA: TimelineClip = {
  id: 'clip-a',
  mediaId: 'media-a',
  kind: 'video',
  start: 0,
  trimStart: 0,
  trimEnd: 10,
};
const clipB: TimelineClip = {
  id: 'clip-b',
  mediaId: 'media-b',
  kind: 'video',
  start: 10,
  trimStart: 2,
  trimEnd: 8,
};

function mainTrack(clips: TimelineClip[]): TimelineTrack[] {
  return [{ id: mainTimelineTrackId, clips, muted: false }];
}

function snapshot(
  clips: TimelineClip[],
  selectedClipId: string | null = null,
): TimelineHistorySnapshot {
  return { tracks: mainTrack(clips), selectedClipId };
}

function mainClips(state: { present: TimelineHistorySnapshot }): TimelineClip[] {
  return state.present.tracks[0]?.clips ?? [];
}

describe('timeline history navigation', () => {
  it('undoes an edit', () => {
    const initial = createTimelineHistoryState();
    const edited = commitTimelineEdit(initial, snapshot([clipA], clipA.id));

    expect(mainClips(undoTimelineEdit(edited))).toEqual([]);
  });

  it('redoes an undone edit', () => {
    const edited = commitTimelineEdit(createTimelineHistoryState(), snapshot([clipA], clipA.id));
    const restored = redoTimelineEdit(undoTimelineEdit(edited));

    expect(restored.present).toEqual(snapshot([clipA], clipA.id));
  });

  it('supports multiple consecutive undo operations', () => {
    const first = commitTimelineEdit(createTimelineHistoryState(), snapshot([clipA], clipA.id));
    const second = commitTimelineEdit(first, snapshot([clipA, clipB], clipB.id));
    const twiceUndone = undoTimelineEdit(undoTimelineEdit(second));

    expect(mainClips(twiceUndone)).toEqual([]);
    expect(twiceUndone.future).toHaveLength(2);
  });

  it('clears the old future after an undo followed by a new edit', () => {
    const first = commitTimelineEdit(createTimelineHistoryState(), snapshot([clipA], clipA.id));
    const second = commitTimelineEdit(first, snapshot([clipA, clipB], clipB.id));
    const undone = undoTimelineEdit(second);
    const branched = commitTimelineEdit(undone, snapshot([clipB], clipB.id));

    expect(branched.future).toEqual([]);
    expect(redoTimelineEdit(branched)).toBe(branched);
  });

  it('does not record a no-op edit', () => {
    const state = createTimelineHistoryState(snapshot([clipA], null));
    const selectedOnly = commitTimelineEdit(state, snapshot([{ ...clipA }], clipA.id));

    expect(selectedOnly.past).toEqual([]);
    expect(selectedOnly.present.selectedClipId).toBe(clipA.id);
  });

  it('limits retained past snapshots', () => {
    let state = createTimelineHistoryState();

    for (let index = 0; index < timelineHistoryLimit + 5; index += 1) {
      state = commitTimelineEdit(
        state,
        snapshot([{ ...clipA, id: `clip-${index}` }], `clip-${index}`),
      );
    }

    expect(state.past).toHaveLength(timelineHistoryLimit);
    expect(state.past[0]?.tracks[0]?.clips[0]?.id).toBe('clip-4');
  });

  it('restores the exact order after a reorder', () => {
    const initial = createTimelineHistoryState(snapshot([clipA, clipB], clipA.id));
    const reordered = commitTimelineEdit(initial, snapshot([clipB, clipA], clipA.id));

    expect(mainClips(undoTimelineEdit(reordered)).map((clip) => clip.id)).toEqual([
      clipA.id,
      clipB.id,
    ]);
  });

  it('restores the selected clip stored in each snapshot', () => {
    const initial = createTimelineHistoryState(snapshot([clipA], clipA.id));
    const edited = commitTimelineEdit(initial, snapshot([clipA, clipB], clipB.id));

    expect(undoTimelineEdit(edited).present.selectedClipId).toBe(clipA.id);
    expect(redoTimelineEdit(undoTimelineEdit(edited)).present.selectedClipId).toBe(clipB.id);
  });
});

describe('timeline history edit identity', () => {
  it('undoes a split back to the original clip', () => {
    const splitTracks = splitTimelineTrackClip(
      mainTrack([clipA]),
      clipA.id,
      4,
      'clip-left',
      'clip-right',
    );
    expect(splitTracks).not.toBeNull();

    const initial = createTimelineHistoryState(snapshot([clipA], clipA.id));
    const edited = commitTimelineEdit(initial, {
      tracks: splitTracks!,
      selectedClipId: 'clip-right',
    });

    expect(mainClips(undoTimelineEdit(edited))).toEqual([clipA]);
  });

  it('redoes a split with the original generated IDs', () => {
    const splitTracks = splitTimelineTrackClip(
      mainTrack([clipA]),
      clipA.id,
      4,
      'clip-left',
      'clip-right',
    );
    expect(splitTracks).not.toBeNull();

    const initial = createTimelineHistoryState(snapshot([clipA], clipA.id));
    const edited = commitTimelineEdit(initial, {
      tracks: splitTracks!,
      selectedClipId: 'clip-right',
    });
    const redone = redoTimelineEdit(undoTimelineEdit(edited));

    expect(mainClips(redone).map((clip) => clip.id)).toEqual(['clip-left', 'clip-right']);
  });

  it('restores a deleted clip at its original position', () => {
    const original = [clipA, clipB, { ...clipA, id: 'clip-c', start: 16 }];
    const afterDelete = deleteTimelineTrackClip(mainTrack(original), clipB.id);
    const initial = createTimelineHistoryState(snapshot(original, clipB.id));
    const edited = commitTimelineEdit(initial, { tracks: afterDelete, selectedClipId: 'clip-c' });

    expect(mainClips(undoTimelineEdit(edited)).map((clip) => clip.id)).toEqual([
      'clip-a',
      'clip-b',
      'clip-c',
    ]);
  });
});

describe('trim history transaction', () => {
  it('records many live trim updates as one undo step', () => {
    const initial = createTimelineHistoryState(snapshot([clipA], clipA.id));
    const started = beginTimelineTrimTransaction(initial, clipA.id);
    const firstUpdate = updateTimelineTrimTransaction(
      started,
      snapshot([{ ...clipA, trimStart: 1 }], clipA.id),
    );
    const secondUpdate = updateTimelineTrimTransaction(
      firstUpdate,
      snapshot([{ ...clipA, trimStart: 3 }], clipA.id),
    );
    const committed = commitTimelineTrimTransaction(secondUpdate);

    expect(committed.past).toHaveLength(1);
    expect(mainClips(undoTimelineEdit(committed))).toEqual([clipA]);
  });

  it('rolls back a cancelled trim without recording history', () => {
    const initial = createTimelineHistoryState(snapshot([clipA], clipA.id));
    const started = beginTimelineTrimTransaction(initial, clipA.id);
    const updated = updateTimelineTrimTransaction(
      started,
      snapshot([{ ...clipA, trimEnd: 6 }], clipA.id),
    );
    const cancelled = cancelTimelineTrimTransaction(updated);

    expect(mainClips(cancelled)).toEqual([clipA]);
    expect(cancelled.past).toEqual([]);
    expect(cancelled.future).toEqual([]);
  });
});

describe('vị trí, kích thước và chữ', () => {
  it('đổi transform hoặc nội dung chữ được ghi lịch sử và hoàn tác được', () => {
    const initial = createTimelineHistoryState(snapshot([clipA], clipA.id));
    const moved = commitTimelineEdit(
      initial,
      snapshot([{ ...clipA, transform: { scale: 0.5, x: 0.2, y: 0 } }], clipA.id),
    );
    const textClip: TimelineClip = {
      ...clipB,
      kind: 'text',
      mediaId: '',
      text: { content: 'A', size: 10, color: '#FFFFFF', bold: true },
    };
    const withText = commitTimelineEdit(moved, snapshot([clipA, textClip], clipA.id));
    const renamed = commitTimelineEdit(
      withText,
      snapshot([clipA, { ...textClip, text: { ...textClip.text!, content: 'B' } }], clipA.id),
    );

    expect(moved.past).toHaveLength(1);
    expect(renamed.past).toHaveLength(3);
    expect(mainClips(undoTimelineEdit(renamed))[1]?.text?.content).toBe('A');
    expect(mainClips(undoTimelineEdit(moved))[0]?.transform).toBeUndefined();
  });
});

describe('timeline history cleanup', () => {
  it('clears past and future when media is removed', () => {
    const first = commitTimelineEdit(createTimelineHistoryState(), snapshot([clipA], clipA.id));
    const withFuture = undoTimelineEdit(first);
    const cleared = clearTimelineHistory(withFuture);

    expect(cleared.past).toEqual([]);
    expect(cleared.future).toEqual([]);
    expect(cleared.present).toEqual(withFuture.present);
  });

  it('updates selection without creating an undo entry', () => {
    const initial = createTimelineHistoryState(snapshot([clipA, clipB], clipA.id));
    const selected = setTimelineHistorySelection(initial, clipB.id);

    expect(selected.present.selectedClipId).toBe(clipB.id);
    expect(selected.past).toEqual([]);
  });
});

describe('chuyển cảnh trong lịch sử', () => {
  it('thêm, đổi độ dài chuyển cảnh là một bước hoàn tác; gán lại y hệt thì không ghi', () => {
    const initial = createTimelineHistoryState(snapshot([clipA, clipB]));
    const withTransition = { ...clipA, transition: { type: 'dissolve' as const, duration: 0.5 } };
    const added = commitTimelineEdit(initial, snapshot([withTransition, clipB]));
    const same = commitTimelineEdit(
      added,
      snapshot([{ ...withTransition, transition: { type: 'dissolve', duration: 0.5 } }, clipB]),
    );
    const longer = commitTimelineEdit(
      added,
      snapshot([{ ...clipA, transition: { type: 'dissolve', duration: 1 } }, clipB]),
    );

    expect(added.past).toHaveLength(1);
    expect(same.past).toHaveLength(1);
    expect(longer.past).toHaveLength(2);
    expect(mainClips(undoTimelineEdit(longer))[0]?.transition).toEqual({
      type: 'dissolve',
      duration: 0.5,
    });
  });
});
