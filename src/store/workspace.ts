import { useAppStore, type AppState } from "./index";

const documentKeys = [
  "metadata",
  "dimensions",
  "layers",
  "activeLayerId",
  "keyframes",
  "activeKeyframeId",
  "fps",
  "selection",
  "zoom",
  "pan",
  "past",
  "future",
  "showGrid",
  "isOnionSkin",
  "isTimelineVisible",
] as const;

export type TabDocument = Pick<AppState, (typeof documentKeys)[number]>;
export interface ProjectTab {
  id: string;
  document: TabDocument;
  saved: string | null;
  starter?: boolean;
  fittedSize?: string;
  fittedViewport?: { width: number; height: number };
}
export interface WorkspaceState {
  tabs: ProjectTab[];
  activeTabId: string | null;
}

let finishCanvasInteraction: (() => void) | undefined;

export function registerCanvasInteractionFinisher(finish: () => void) {
  finishCanvasInteraction = finish;
  return () => {
    if (finishCanvasInteraction === finish) finishCanvasInteraction = undefined;
  };
}

function snapshot(state: AppState): TabDocument {
  return Object.fromEntries(
    documentKeys.map((key) => [key, state[key]]),
  ) as TabDocument;
}

export function projectSignature(document: TabDocument) {
  return JSON.stringify([
    document.metadata.updatedAt,
    document.metadata.name,
    document.fps,
  ]);
}

export function isTabDirty(tab: ProjectTab) {
  return tab.saved !== projectSignature(tab.document);
}

export function currentTabs(state = useAppStore.getState()) {
  return state.tabs.map((tab) =>
    tab.id === state.activeTabId
      ? { ...tab, document: snapshot(state), saved: activeSaved(tab, state) }
      : tab,
  );
}

function activeSaved(tab: ProjectTab, state: AppState) {
  return tab.document.past === state.past &&
    tab.document.metadata === state.metadata
    ? tab.saved
    : null;
}

const viewDefaults = {
  selection: null,
  zoom: 1,
  pan: { x: 0, y: 0 },
  past: [],
  future: [],
  showGrid: false,
  isOnionSkin: false,
  isTimelineVisible: false,
  fps: 12,
};

function replaceWorkspace(tabs: ProjectTab[], active: ProjectTab) {
  useAppStore.setState({
    ...active.document,
    tabs,
    activeTabId: active.id,
    isPlaying: false,
    isAskAIDialogOpen: false,
    aiPreviewResult: null,
  });
}

function openDocument(
  document: TabDocument,
  starter = false,
  id: string = crypto.randomUUID(),
) {
  finishCanvasInteraction?.();
  const tabs = currentTabs();
  const tab: ProjectTab = {
    id,
    document,
    saved: projectSignature(document),
    starter,
  };
  const only = tabs[0];
  replaceWorkspace(
    tabs.length === 1 &&
      only.starter &&
      !isTabDirty(only) &&
      only.document.past.length === 0
      ? [tab]
      : [...tabs, tab],
    tab,
  );
}

export function newProjectTab(width = 64, height = 64, starter = false) {
  const now = new Date().toISOString();
  const layer = {
    id: crypto.randomUUID(),
    name: "Layer 1",
    visible: true,
    opacity: 1,
    data: new Uint8ClampedArray(width * height * 4),
  };
  const frame = { id: crypto.randomUUID(), layers: [layer] };
  openDocument(
    {
      ...viewDefaults,
      metadata: { name: "Untitled Project", createdAt: now, updatedAt: now },
      dimensions: { width, height },
      layers: [layer],
      keyframes: [frame],
      activeLayerId: layer.id,
      activeKeyframeId: frame.id,
    },
    starter,
  );
}

export function openProjectTab(
  ...args: Parameters<AppState["loadProjectState"]>
) {
  const [metadata, dimensions, layers, keyframes, activeLayerId, fps, frameId] =
    args;
  openDocument({
    ...viewDefaults,
    metadata,
    dimensions,
    layers,
    keyframes,
    activeLayerId,
    fps,
    activeKeyframeId:
      keyframes.find((frame) => frame.id === frameId)?.id ??
      keyframes[0]?.id ??
      null,
  });
}

export function reopenSavedProject(
  id: string,
  document: Pick<
    TabDocument,
    | "metadata"
    | "dimensions"
    | "layers"
    | "keyframes"
    | "activeLayerId"
    | "activeKeyframeId"
    | "fps"
  >,
) {
  if (useAppStore.getState().tabs.some((tab) => tab.id === id)) {
    activateTab(id);
  } else {
    openDocument({ ...viewDefaults, ...document }, false, id);
  }
}

export function activateTab(id: string) {
  const state = useAppStore.getState();
  if (state.activeTabId === id || !state.tabs.some((tab) => tab.id === id))
    return;
  finishCanvasInteraction?.();
  const tabs = currentTabs();
  const next = tabs.find((tab) => tab.id === id);
  if (next) replaceWorkspace(tabs, next);
}

export function closeTab(id: string) {
  const state = useAppStore.getState();
  const tabs = currentTabs(state);
  const index = tabs.findIndex((tab) => tab.id === id);
  if (index < 0) return;
  tabs.splice(index, 1);
  if (!tabs.length) {
    useAppStore.setState({ tabs, activeTabId: null });
    newProjectTab(64, 64, true);
  } else if (state.activeTabId === id) {
    replaceWorkspace(tabs, tabs[Math.min(index, tabs.length - 1)]);
  } else {
    useAppStore.setState({ tabs });
  }
}

export function markTabSaved(id: string) {
  useAppStore.setState({
    tabs: currentTabs().map((tab) =>
      tab.id === id
        ? { ...tab, saved: projectSignature(tab.document), starter: false }
        : tab,
    ),
  });
}

export function restoreWorkspace(tabs: ProjectTab[], activeId: string) {
  const active = tabs.find((tab) => tab.id === activeId) ?? tabs[0];
  if (active) replaceWorkspace(tabs, active);
}
