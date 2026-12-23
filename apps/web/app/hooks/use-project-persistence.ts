import type { ProjectCanvas, ProjectResponse, ProjectSummary } from '@ag-go-video-editor/shared';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import type { LocalMediaItem } from '../lib/local-media';
import { fromProjectTimeline, getProjectSaveKey, toProjectTimeline } from '../lib/project-timeline';
import {
  createProject,
  getProject,
  listProjects,
  ProjectConflictError,
  ProjectNotFoundError,
  saveProject,
} from '../lib/projects-api';
import type { TimelineTrack } from '../lib/timeline-tracks';

export type ProjectSaveState =
  | { kind: 'loading' }
  | { kind: 'saved'; savedAt: Date | null }
  | { kind: 'saving' }
  | { kind: 'waiting-upload' }
  | { kind: 'error'; message: string }
  | { kind: 'conflict'; message: string }
  | { kind: 'unavailable'; message: string };

type PersistencePhase = 'loading' | 'idle' | 'saving' | 'error' | 'conflict' | 'unavailable';

interface UseProjectPersistenceOptions {
  tracks: readonly TimelineTrack[];
  canvas: ProjectCanvas;
  background: string;
  mediaItems: readonly LocalMediaItem[];
  onProjectLoaded: (
    tracks: TimelineTrack[],
    canvas: ProjectCanvas,
    background: string,
    projectId: string,
  ) => void;
}

const projectQueryParameter = 'project';
const lastProjectStorageKey = 'ag-video-editor:last-project';
// Gom các thao tác liên tiếp thành một lần lưu.
const autosaveDelayMs = 1000;
const saveRetryDelayMs = 5000;
const fallbackProjectName = 'Dự án chưa đặt tên';

function readStoredProjectId(): string | null {
  try {
    return window.localStorage.getItem(lastProjectStorageKey);
  } catch {
    return null;
  }
}

function rememberProject(projectId: string): void {
  try {
    window.localStorage.setItem(lastProjectStorageKey, projectId);
  } catch {
    // Trình duyệt chặn localStorage thì vẫn mở được dự án qua URL.
  }

  const url = new URL(window.location.href);
  url.searchParams.set(projectQueryParameter, projectId);
  window.history.replaceState(null, '', url);
}

function getProjectUrl(projectId: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set(projectQueryParameter, projectId);
  return url.toString();
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

async function openInitialProject(signal: AbortSignal): Promise<ProjectResponse> {
  const requestedId =
    new URL(window.location.href).searchParams.get(projectQueryParameter) ?? readStoredProjectId();

  if (requestedId) {
    try {
      return await getProject(requestedId, signal);
    } catch (error) {
      // Dự án trong URL/localStorage không còn thì mở dự án gần nhất thay vì báo lỗi.
      if (!(error instanceof ProjectNotFoundError)) {
        throw error;
      }
    }
  }

  const [latest] = await listProjects(signal);
  return latest ? getProject(latest.id, signal) : createProject();
}

export function useProjectPersistence({
  tracks,
  canvas,
  background,
  mediaItems,
  onProjectLoaded,
}: UseProjectPersistenceOptions) {
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectName, setProjectName] = useState(fallbackProjectName);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [phase, setPhase] = useState<PersistencePhase>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const isLeavingRef = useRef(false);
  const projectRef = useRef<{ id: string; version: number } | null>(null);
  const savedKeyRef = useRef<string | null>(null);
  const activeSaveRef = useRef<Promise<boolean> | null>(null);
  const projectTimeline = useMemo(
    () => toProjectTimeline(tracks, mediaItems, canvas, background),
    [background, canvas, tracks, mediaItems],
  );
  const currentKey = projectTimeline ? getProjectSaveKey(projectName, projectTimeline) : null;
  const isDirty = savedKey !== null && currentKey !== savedKey;
  const latestRef = useRef({ name: projectName, timeline: projectTimeline, key: currentKey });

  useEffect(() => {
    latestRef.current = { name: projectName, timeline: projectTimeline, key: currentKey };
  }, [currentKey, projectName, projectTimeline]);

  const markSaved = (saved: ProjectResponse, key: string) => {
    projectRef.current = { id: saved.id, version: saved.version };
    savedKeyRef.current = key;
    setSavedKey(key);
    setSavedAt(new Date(saved.updatedAt));
  };

  const applyLoadedProject = useEffectEvent((loaded: ProjectResponse) => {
    rememberProject(loaded.id);
    setProjectId(loaded.id);
    setProjectName(loaded.name);
    markSaved(loaded, getProjectSaveKey(loaded.name, loaded.timeline));
    setPhase('idle');
    const opened = fromProjectTimeline(loaded.timeline);
    onProjectLoaded(opened.tracks, opened.canvas, opened.background, loaded.id);
  });

  const showUnavailable = useEffectEvent((error: unknown) => {
    setMessage(getErrorMessage(error, 'Không mở được dự án.'));
    setPhase('unavailable');
  });

  useEffect(() => {
    const controller = new AbortController();

    openInitialProject(controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) {
          applyLoadedProject(loaded);
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          showUnavailable(error);
        }
      });

    return () => controller.abort();
  }, []);

  const saveLatest = async (): Promise<boolean> => {
    const project = projectRef.current;
    const { name, timeline, key } = latestRef.current;

    if (!project || !timeline || key === null) {
      return false;
    }

    if (key === savedKeyRef.current) {
      return true;
    }

    setPhase('saving');

    try {
      markSaved(await saveProject(project.id, { version: project.version, name, timeline }), key);
      setMessage(null);
      setPhase('idle');
      return true;
    } catch (error) {
      setMessage(getErrorMessage(error, 'Không lưu được dự án.'));
      setPhase(error instanceof ProjectConflictError ? 'conflict' : 'error');
      return false;
    }
  };

  // Hai lượt lưu chạy chồng sẽ gửi cùng số phiên bản và bị máy chủ báo xung đột, nên lượt sau chờ lượt trước.
  const saveNow = (): Promise<boolean> => {
    const previousSave = activeSaveRef.current;
    const save = previousSave
      ? previousSave.then((isSaved) => isSaved && saveLatest())
      : saveLatest();
    activeSaveRef.current = save;

    return save.finally(() => {
      if (activeSaveRef.current === save) {
        activeSaveRef.current = null;
      }
    });
  };

  const runAutosave = useEffectEvent(() => {
    void saveNow();
  });

  useEffect(() => {
    if (phase !== 'idle' || !isDirty || currentKey === null) {
      return;
    }

    const timer = setTimeout(runAutosave, autosaveDelayMs);
    return () => clearTimeout(timer);
  }, [currentKey, isDirty, phase]);

  useEffect(() => {
    if (phase !== 'error') {
      return;
    }

    const timer = setTimeout(() => setPhase('idle'), saveRetryDelayMs);
    return () => clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    if (!isDirty && phase !== 'saving') {
      return;
    }

    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      if (!isLeavingRef.current) {
        event.preventDefault();
      }
    };

    window.addEventListener('beforeunload', warnBeforeLeaving);
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving);
  }, [isDirty, phase]);

  const hasUnsavedChanges = isDirty || phase === 'saving';

  const leaveTo = async (nextProjectId: string) => {
    if (hasUnsavedChanges && !(await saveNow())) {
      return;
    }

    isLeavingRef.current = true;
    window.location.assign(getProjectUrl(nextProjectId));
  };

  const saveState: ProjectSaveState =
    phase === 'loading'
      ? { kind: 'loading' }
      : phase === 'unavailable'
        ? { kind: 'unavailable', message: message ?? 'Không mở được dự án.' }
        : phase === 'conflict'
          ? { kind: 'conflict', message: message ?? 'Dự án đã được lưu ở nơi khác.' }
          : phase === 'error'
            ? { kind: 'error', message: message ?? 'Không lưu được dự án.' }
            : phase === 'saving' || (isDirty && currentKey !== null)
              ? { kind: 'saving' }
              : isDirty
                ? { kind: 'waiting-upload' }
                : { kind: 'saved', savedAt };

  return {
    projectId,
    projectName,
    projects,
    saveState,
    saveNow,
    renameProject: (name: string) => {
      const trimmedName = name.trim();

      if (trimmedName) {
        setProjectName(trimmedName.slice(0, 120));
      }
    },
    retrySave: () => setPhase('idle'),
    reloadProject: () => {
      isLeavingRef.current = true;
      window.location.reload();
    },
    loadProjects: () => {
      listProjects()
        .then(setProjects)
        .catch(() => setProjects([]));
    },
    openProject: (nextProjectId: string) => {
      if (nextProjectId !== projectId) {
        void leaveTo(nextProjectId);
      }
    },
    createNewProject: async () => {
      if (hasUnsavedChanges && !(await saveNow())) {
        return;
      }

      try {
        const created = await createProject();
        await leaveTo(created.id);
      } catch (error) {
        setMessage(getErrorMessage(error, 'Không tạo được dự án mới.'));
        setPhase('error');
      }
    },
  };
}
