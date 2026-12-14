import { openProjectDatabase as database } from "../../store/projectDatabase";
import { useEffect, useState } from "react";
import { useAppStore } from "../../store";
import {
  currentTabs,
  isTabDirty,
  projectSignature,
  restoreWorkspace,
  type ProjectTab,
  type TabDocument,
} from "../../store/workspace";

type LegacyDraft = Pick<
  TabDocument,
  | "metadata"
  | "dimensions"
  | "layers"
  | "keyframes"
  | "activeLayerId"
  | "activeKeyframeId"
  | "fps"
>;
interface SessionIndex {
  ids: string[];
  activeId: string;
}

function read<T>(store: IDBObjectStore, key: string) {
  return new Promise<T | undefined>((resolve, reject) => {
    const request = store.get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readSession(db: IDBDatabase) {
  const store = () => db.transaction("drafts").objectStore("drafts");
  const index = await read<SessionIndex>(store(), "workspace");
  if (index) {
    const rows = store();
    const tabs = await Promise.all(
      index.ids.map((id) => read<ProjectTab>(rows, "tab:" + id)),
    );
    return {
      tabs: tabs.filter((tab): tab is ProjectTab => !!tab),
      activeId: index.activeId,
    };
  }
  const legacy = await read<LegacyDraft>(store(), "current");
  if (!legacy) return null;
  const id = crypto.randomUUID();
  const document: TabDocument = {
    ...legacy,
    past: [],
    future: [],
    selection: null,
    zoom: 1,
    pan: { x: 0, y: 0 },
    showGrid: false,
    isOnionSkin: false,
    isTimelineVisible: false,
  };
  return { tabs: [{ id, document, saved: null }], activeId: id };
}

function recoveryTab(tab: ProjectTab): ProjectTab {
  const document = tab.document;
  return {
    ...tab,
    starter: false,
    saved: isTabDirty(tab) ? null : projectSignature(document),
    document: {
      ...document,
      past: [],
      future: [],
      keyframes: document.keyframes.map((frame) =>
        frame.id === document.activeKeyframeId
          ? { ...frame, layers: document.layers }
          : frame,
      ),
    },
  };
}

function changed(previous: ProjectTab | undefined, tab: ProjectTab) {
  return (
    !previous ||
    previous.saved !== tab.saved ||
    previous.fittedSize !== tab.fittedSize ||
    previous.fittedViewport !== tab.fittedViewport ||
    Object.entries(tab.document).some(
      ([key, value]) => previous.document[key as keyof TabDocument] !== value,
    )
  );
}

export function Recovery({ hideStatus = false }: { hideStatus?: boolean }) {
  const [ready, setReady] = useState(false);
  const [draft, setDraft] =
    useState<Awaited<ReturnType<typeof readSession>>>(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    let cancelled = false;
    database()
      .then(async (db) => {
        try {
          const session = await readSession(db);
          if (cancelled) return;
          if (session?.tabs.length) setDraft(session);
          else setReady(true);
        } finally {
          db.close();
        }
      })
      .catch(() => {
        if (!cancelled) setStatus("Recovery unavailable");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let previous = new Map<string, ProjectTab>();
    let previousActive: string | null = null;
    let db: IDBDatabase | undefined;

    const flush = () => {
      if (!db || cancelled) return;
      clearTimeout(timer);
      timer = undefined;
      const state = useAppStore.getState();
      if (!state.activeTabId) return;
      const openTabs = currentTabs(state);
      const only = openTabs[0];
      const tabs =
        openTabs.length === 1 && only.starter && !isTabDirty(only)
          ? []
          : openTabs;
      if (!tabs.length && !previous.size) return;
      const ids = tabs.map(({ id }) => id);
      const removed = [...previous.keys()].filter((id) => !ids.includes(id));
      const updated = tabs.filter((tab) => changed(previous.get(tab.id), tab));
      if (
        !removed.length &&
        !updated.length &&
        previousActive === state.activeTabId
      )
        return;
      const tx = db.transaction("drafts", "readwrite");
      const store = tx.objectStore("drafts");
      for (const id of removed) store.delete("tab:" + id);
      for (const tab of updated) store.put(recoveryTab(tab), "tab:" + tab.id);
      if (ids.length)
        store.put({ ids, activeId: state.activeTabId }, "workspace");
      else store.delete("workspace");
      store.delete("current");
      previous = new Map(tabs.map((tab) => [tab.id, tab]));
      previousActive = state.activeTabId;
      tx.oncomplete = () => {
        if (!cancelled) setStatus("Recovery saved");
      };
      tx.onabort = () => {
        previous = new Map();
        previousActive = null;
        if (!cancelled) setStatus("Recovery unavailable");
      };
    };

    database()
      .then((connection) => {
        if (cancelled) connection.close();
        else {
          db = connection;
          flush();
        }
      })
      .catch(() => {
        if (!cancelled) setStatus("Recovery unavailable");
      });

    const unsubscribe = useAppStore.subscribe((state, prior) => {
      if (
        state.activeTabId !== prior.activeTabId ||
        state.tabs.length !== prior.tabs.length
      ) {
        flush();
      } else if (!timer) {
        timer = setTimeout(flush, 1200);
      }
    });
    window.addEventListener("pagehide", flush);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      unsubscribe();
      window.removeEventListener("pagehide", flush);
      db?.close();
    };
  }, [ready]);

  const discard = async () => {
    try {
      const db = await database();
      const tx = db.transaction("drafts", "readwrite");
      const store = tx.objectStore("drafts");
      store.delete("workspace");
      store.delete("current");
      for (const tab of draft?.tabs ?? []) store.delete("tab:" + tab.id);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      }).finally(() => db.close());
      setReady(true);
    } catch {
      setStatus("Recovery unavailable");
    }
    setDraft(null);
  };

  return (
    <>
      {!hideStatus && (
        <span className="hidden sm:inline text-neutral-500" aria-live="polite">
          {status}
        </span>
      )}
      {draft && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="recovery-title"
          className="fixed inset-0 z-[100] grid place-items-center bg-black/70 p-4"
        >
          <div className="w-full max-w-sm rounded-lg border border-white/10 bg-[#191c23] p-5 shadow-xl">
            <h2
              id="recovery-title"
              className="text-lg font-semibold text-white"
            >
              Recover your last session?
            </h2>
            <p className="mt-2 text-sm text-neutral-300">
              {draft.tabs.length === 1
                ? `A local recovery copy of “${draft.tabs[0].document.metadata.name}” is available.`
                : `Local recovery copies of ${draft.tabs.length} open projects are available.`}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                className="rounded px-3 py-2 text-sm hover:bg-white/10"
                onClick={() => void discard()}
              >
                Discard
              </button>
              <button
                autoFocus
                className="rounded bg-indigo-600 px-3 py-2 text-sm text-white hover:bg-indigo-500"
                onClick={() => {
                  restoreWorkspace(draft.tabs, draft.activeId);
                  setDraft(null);
                  setReady(true);
                  setStatus("Recovered");
                }}
              >
                Recover
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
