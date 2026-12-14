import { useFocusMode } from "../../store/focusMode";
import { useEffect, useRef, useState } from "react";
import { Minimize, Plus, X } from "lucide-react";
import { useAppStore } from "../../store";
import {
  activateTab,
  closeTab,
  currentTabs,
  isTabDirty,
} from "../../store/workspace";
import { saveProject, useSaveStatus } from "../../store/savedProjects";
import { NewProjectDialog } from "./NewProjectDialog";

export function ProjectTabs({ compact = false }: { compact?: boolean }) {
  const state = useAppStore();
  const tabs = currentTabs(state);
  const activeButton = useRef<HTMLButtonElement>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const saveMessage = useSaveStatus((state) => state.message);
  const [closing, setClosing] = useState<string | null>(null);
  const pending = tabs.find((tab) => tab.id === closing);

  useEffect(() => {
    activeButton.current?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
  }, [state.activeTabId]);

  return (
    <div className="flex shrink-0 border-b border-white/10 bg-[#191c23]">
      <div
        role="tablist"
        aria-label="Open projects"
        className={`flex min-w-0 overflow-x-auto ${compact ? "no-scrollbar" : ""}`}
      >
        {tabs.map((tab, index) => {
          const active = tab.id === state.activeTabId;
          const name = tab.document.metadata.name || "Untitled Project";
          const duplicates = tabs.filter(
            (item) =>
              (item.document.metadata.name || "Untitled Project") === name,
          );
          const label =
            duplicates.length > 1
              ? name + " (" + (duplicates.indexOf(tab) + 1) + ")"
              : name;
          const dirty = isTabDirty(tab);
          return (
            <div
              key={tab.id}
              role="presentation"
              className={`flex shrink-0 items-center border-b-2 ${active ? "border-indigo-400 bg-indigo-500/15 text-white" : "border-transparent text-neutral-400 hover:bg-white/5"}`}
            >
              <button
                type="button"
                role="tab"
                id={`tab-${tab.id}`}
                aria-controls="project-workspace"
                aria-selected={active}
                aria-label={dirty ? label + ", unsaved changes" : label}
                tabIndex={active ? 0 : -1}
                ref={active ? activeButton : undefined}
                title={label}
                className={`flex max-w-52 items-center focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-indigo-400 ${compact ? "h-[22px] gap-1.5 px-2 text-[11px]" : "h-9 gap-2 px-3 text-xs"}`}
                onClick={() => activateTab(tab.id)}
                onKeyDown={(event) => {
                  const offsets: Record<string, number> = {
                    ArrowLeft: (index + tabs.length - 1) % tabs.length,
                    ArrowRight: (index + 1) % tabs.length,
                    Home: 0,
                    End: tabs.length - 1,
                  };
                  const next = tabs[offsets[event.key]];
                  if (!next) return;
                  event.preventDefault();
                  event.stopPropagation();
                  activateTab(next.id);
                  document.getElementById(`tab-${next.id}`)?.focus();
                }}
              >
                <span className="truncate">{label}</span>
                {dirty && (
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-300"
                  />
                )}
              </button>
              <button
                type="button"
                aria-label={`Close ${label}`}
                title={`Close ${label}`}
                className="mr-1 rounded p-1 hover:bg-white/10 focus-visible:outline-indigo-400"
                onClick={() => {
                  if (dirty) {
                    setSaveFailed(false);
                    setClosing(tab.id);
                  } else {
                    closeTab(tab.id);
                  }
                }}
              >
                <X size={compact ? 11 : 14} />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        aria-label="New project"
        title="New project"
        onClick={() => setCreating(true)}
        className="px-3 text-neutral-400 hover:bg-white/10 hover:text-white"
      >
        <Plus size={compact ? 13 : 16} />
      </button>
      {compact && (
        <button
          type="button"
          aria-label="Exit Focus Mode"
          title="Exit Focus Mode (Shift+F)"
          onClick={() => useFocusMode.getState().toggleFocusMode()}
          className="ml-auto px-3 text-neutral-400 hover:bg-white/10 hover:text-white"
        >
          <Minimize size={13} />
        </button>
      )}
      {creating && <NewProjectDialog onClose={() => setCreating(false)} />}
      {pending && (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-black/70 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="close-project-title"
            className="w-full max-w-sm rounded-lg border border-white/10 bg-[#191c23] p-5"
            onKeyDown={(event) => {
              if (event.key === "Escape" && !saving) setClosing(null);
            }}
          >
            <h2 id="close-project-title" className="font-semibold text-white">
              Save changes?
            </h2>
            <p className="mt-2 break-words text-sm text-neutral-300">
              “{pending.document.metadata.name || "Untitled Project"}” has
              unsaved changes.
            </p>
            {saveFailed && (
              <p role="alert" className="mt-2 text-sm text-red-300">
                {saveMessage}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2 text-sm">
              <button
                autoFocus
                disabled={saving}
                className="rounded px-3 py-2 hover:bg-white/10"
                onClick={() => setClosing(null)}
              >
                Cancel
              </button>
              <button
                disabled={saving}
                className="rounded px-3 py-2 hover:bg-white/10"
                onClick={() => {
                  closeTab(pending.id);
                  setClosing(null);
                }}
              >
                Discard
              </button>
              <button
                className="rounded bg-indigo-600 px-3 py-2 text-white hover:bg-indigo-500"
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  setSaveFailed(false);
                  const saved = await saveProject(pending.id);
                  setSaving(false);
                  if (saved) {
                    closeTab(pending.id);
                    setClosing(null);
                  } else {
                    setSaveFailed(true);
                  }
                }}
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
