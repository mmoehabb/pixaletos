import { useFocusMode } from "./store/focusMode";
import { useSaveStatus } from "./store/savedProjects";
import { ProjectTabs } from "./components/workspace/ProjectTabs";
import { newProjectTab } from "./store/workspace";
import { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Maximize,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";
import { BrushControls } from "./components/workspace/BrushControls";
import { Toolbar } from "./components/workspace/Toolbar";
import { PixelCanvas } from "./components/workspace/PixelCanvas";
import { RightPanel } from "./components/workspace/RightPanel";
import { KeyboardShortcuts } from "./components/workspace/KeyboardShortcuts";
import { MenuBar } from "./components/workspace/MenuBar";
import { TimelineDock } from "./components/workspace/TimelineDock";
import { ReferenceView } from "./components/workspace/ReferenceView";
import { hasUnsavedChanges } from "./utils/project";
import { Recovery } from "./components/workspace/Recovery";
import { AskAIDialog } from "./components/workspace/AskAIDialog";
import { useAppStore } from "./store";
import { useReferenceViewStore } from "./store/referenceView";
import packageJson from "../package.json";

function App() {
  const {
    isFocusMode,
    openDrawer,
    toggleFocusMode,
    toggleDrawer,
    closeDrawer,
  } = useFocusMode();
  const saveStatus = useSaveStatus((state) => state.message);
  const [isRightPanelOpen, setIsRightPanelOpen] = useState(false);
  const {
    activeTabId,
    layers,
    dimensions,
    metadata,
    zoom,
    currentTool,
    setZoom,
    isTimelineVisible,
    setIsTimelineVisible,
  } = useAppStore();

  const isReferenceOpen = useReferenceViewStore((s) => s.isOpen);
  const toggleReferenceOpen = useReferenceViewStore((s) => s.toggleOpen);

  useEffect(() => {
    if (!useAppStore.getState().activeTabId) newProjectTab(64, 64, true);
  }, []);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (hasUnsavedChanges()) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#111318] font-sans text-neutral-200">
      <KeyboardShortcuts />
      <header
        className={
          isFocusMode
            ? "contents"
            : "z-20 flex flex-wrap flex-shrink-0 items-center border-b border-white/8 bg-[#191c23] px-2 sm:px-4 shadow-sm"
        }
      >
        <div
          hidden={isFocusMode}
          className="hidden [&[hidden]]:hidden md:flex h-12 mr-4 xl:mr-8 items-center gap-2.5 text-sm font-semibold tracking-tight text-white"
        >
          <span
            aria-hidden="true"
            className="grid h-6 w-6 grid-cols-2 gap-0.5 rounded-md bg-indigo-500 p-1 shadow-[0_0_18px_rgba(99,102,241,0.35)]"
          >
            <span className="rounded-[1px] bg-white" />
            <span className="rounded-[1px] bg-indigo-200" />
            <span className="rounded-[1px] bg-indigo-200" />
            <span className="rounded-[1px] bg-white" />
          </span>
          <span>
            Pixaletos
            <span className="ml-1.5 text-xs text-neutral-400 font-normal">
              v{packageJson.version}
            </span>
          </span>
        </div>
        <MenuBar />
        {!isFocusMode && <BrushControls />}
        <div
          hidden={isFocusMode}
          className="ml-auto flex [&[hidden]]:hidden h-12 items-center gap-2"
        >
          <div className="hidden sm:block rounded-full border border-indigo-400/15 bg-indigo-400/8 px-2.5 py-1 text-[11px] font-medium text-indigo-200">
            Pixel editor
          </div>
          <button
            type="button"
            onClick={toggleFocusMode}
            aria-label="Enter Focus Mode"
            title="Focus Mode (Shift+F)"
            className="rounded p-2 text-neutral-400 hover:bg-white/10 hover:text-white"
          >
            <Maximize size={16} />
          </button>
          <button
            onClick={() => setIsRightPanelOpen(!isRightPanelOpen)}
            className="md:hidden flex items-center justify-center rounded p-1.5 text-neutral-400 hover:bg-white/10 hover:text-white"
            aria-label={
              isRightPanelOpen ? "Close right panel" : "Open right panel"
            }
          >
            {isRightPanelOpen ? (
              <PanelRightClose size={18} />
            ) : (
              <PanelRightOpen size={18} />
            )}
          </button>
        </div>
      </header>
      <ProjectTabs compact={isFocusMode} />

      {/* Main Workspace */}
      <div
        id="project-workspace"
        role="tabpanel"
        aria-labelledby={activeTabId ? `tab-${activeTabId}` : undefined}
        className="flex flex-col-reverse md:flex-row flex-1 overflow-hidden relative"
      >
        <div
          id="workspace-tools"
          inert={isFocusMode && openDrawer !== "left"}
          className={
            isFocusMode
              ? `absolute inset-y-0 left-11 z-50 flex w-64 max-w-[calc(100%-5.5rem)] flex-col overflow-y-auto bg-neutral-900 shadow-xl transition-[transform,visibility] motion-reduce:transition-none ${openDrawer === "left" ? "translate-x-0" : "invisible -translate-x-[calc(100%+2.75rem)]"}`
              : "contents"
          }
        >
          {(!isFocusMode || openDrawer === "left") && (
            <Toolbar compact={isFocusMode} />
          )}
          {isFocusMode && openDrawer === "left" && (
            <div className="px-3 pb-3">
              <BrushControls compact />
            </div>
          )}
        </div>

        <div className="flex-1 flex flex-col relative overflow-hidden bg-neutral-950">
          {layers.length > 0 && <PixelCanvas key={activeTabId} />}
          <ReferenceView hidden={isFocusMode} />
          {!isFocusMode && isTimelineVisible && (
            <TimelineDock key={activeTabId} />
          )}
        </div>

        {/* Right panel overlay for mobile */}
        {!isFocusMode && isRightPanelOpen && (
          <div
            className="md:hidden absolute inset-0 z-40 bg-black/50"
            onClick={() => setIsRightPanelOpen(false)}
            aria-hidden="true"
          />
        )}
        <div
          id="workspace-layers"
          inert={isFocusMode && openDrawer !== "right"}
          className={
            isFocusMode
              ? `absolute inset-y-0 right-11 z-50 flex max-w-[calc(100%-5.5rem)] overflow-auto bg-neutral-900 shadow-xl transition-[transform,visibility] motion-reduce:transition-none ${openDrawer === "right" ? "translate-x-0" : "invisible translate-x-[calc(100%+2.75rem)]"}`
              : `absolute inset-y-0 right-0 z-50 transform transition-transform duration-200 ease-in-out md:relative md:transform-none ${isRightPanelOpen ? "translate-x-0" : "translate-x-full md:translate-x-0"}`
          }
        >
          <RightPanel />
        </div>
        {isFocusMode && (
          <>
            {openDrawer && (
              <div
                className="absolute inset-0 z-40 bg-black/25"
                onPointerDown={(event) => event.preventDefault()}
                onClick={closeDrawer}
                aria-hidden="true"
              />
            )}
            <button
              type="button"
              aria-expanded={openDrawer === "left"}
              aria-controls="workspace-tools"
              aria-label={openDrawer === "left" ? "Hide tools" : "Show tools"}
              onClick={() => toggleDrawer("left")}
              className="absolute left-0 top-1/2 z-[60] grid h-11 w-11 -translate-y-1/2 place-items-center text-neutral-400 hover:text-white focus-visible:text-white"
            >
              <span className="rounded border border-white/10 bg-neutral-900/80 p-1">
                {openDrawer === "left" ? (
                  <ChevronLeft size={14} />
                ) : (
                  <ChevronRight size={14} />
                )}
              </span>
            </button>
            <button
              type="button"
              aria-expanded={openDrawer === "right"}
              aria-controls="workspace-layers"
              aria-label={
                openDrawer === "right"
                  ? "Hide layers panel"
                  : "Show layers panel"
              }
              onClick={() => toggleDrawer("right")}
              className="absolute right-0 top-1/2 z-[60] grid h-11 w-11 -translate-y-1/2 place-items-center text-neutral-400 hover:text-white focus-visible:text-white"
            >
              <span className="rounded border border-white/10 bg-neutral-900/80 p-1">
                {openDrawer === "right" ? (
                  <ChevronRight size={14} />
                ) : (
                  <ChevronLeft size={14} />
                )}
              </span>
            </button>
            <FocusSaveNotice />
          </>
        )}
      </div>

      <AskAIDialog key={activeTabId} />

      {/* Status Bar */}
      <div
        className={
          isFocusMode
            ? "contents"
            : "z-20 flex h-7 flex-shrink-0 items-center justify-between border-t border-white/8 bg-[#191c23] px-3 text-xs text-neutral-400"
        }
      >
        <div className={isFocusMode ? "contents" : "flex gap-4 items-center"}>
          <Recovery hideStatus={isFocusMode} />
          <div
            hidden={isFocusMode}
            className="flex items-center gap-4 [&[hidden]]:hidden"
          >
            <span
              role="status"
              title={saveStatus}
              className="max-w-40 truncate text-neutral-300 sm:max-w-xs"
            >
              {saveStatus}
            </span>
            <input
              aria-label="Project name"
              title="Project name"
              value={metadata.name}
              onChange={(event) =>
                useAppStore.setState((state) => ({
                  metadata: {
                    ...state.metadata,
                    name: event.target.value,
                    updatedAt: new Date().toISOString(),
                  },
                }))
              }
              className="hidden lg:block w-32 rounded bg-transparent px-1 text-neutral-300 hover:bg-white/10 focus:bg-neutral-800"
            />
            <button
              onClick={() => setIsTimelineVisible(!isTimelineVisible)}
              className={`px-2 py-0.5 rounded transition-colors ${
                isTimelineVisible
                  ? "bg-indigo-500/20 text-indigo-300"
                  : "hover:bg-white/10 hover:text-white"
              }`}
            >
              Timeline
            </button>
            <button
              onClick={toggleReferenceOpen}
              className={`px-2 py-0.5 rounded transition-colors ${
                isReferenceOpen
                  ? "bg-indigo-500/20 text-indigo-300"
                  : "hover:bg-white/10 hover:text-white"
              }`}
            >
              Reference
            </button>
            <div className="w-px h-4 bg-white/10" />
            <span>
              Tool:{" "}
              <span className="capitalize text-neutral-100">{currentTool}</span>
            </span>
            <span>
              Size: {dimensions.width}x{dimensions.height}
            </span>
          </div>
        </div>
        <div
          hidden={isFocusMode}
          className="flex items-center gap-1 [&[hidden]]:hidden"
        >
          <button
            aria-label="Zoom out"
            onClick={() => setZoom(Math.max(0.1, zoom - 0.5))}
            className="flex cursor-pointer items-center justify-center rounded px-2 py-1 transition-colors hover:bg-white/6 hover:text-white"
          >
            -
          </button>
          <span className="w-12 px-2 text-center text-neutral-100">
            {Math.round(zoom * 100)}%
          </span>
          <button
            aria-label="Zoom in"
            onClick={() => setZoom(Math.min(20, zoom + 0.5))}
            className="flex cursor-pointer items-center justify-center rounded px-2 py-1 transition-colors hover:bg-white/6 hover:text-white"
          >
            +
          </button>
        </div>
      </div>
    </div>
  );
}

function FocusSaveNotice() {
  const [message, setMessage] = useState("");

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = useSaveStatus.subscribe(({ message }) => {
      clearTimeout(timer);
      setMessage(message);
      if (message === "Saved in this browser") {
        timer = setTimeout(() => setMessage(""), 2200);
      }
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, []);

  if (!message) return null;
  return (
    <p
      role="status"
      className="pointer-events-none absolute inset-x-12 bottom-4 z-30 mx-auto w-fit rounded border border-white/10 bg-[#191c23] px-3 py-1.5 text-center text-xs shadow-lg"
    >
      {message}
    </p>
  );
}

export default App;
