import { create } from "zustand";
import { useAppStore } from "./index";
import { openProjectDatabase } from "./projectDatabase";
import { currentTabs, markTabSaved, type TabDocument } from "./workspace";

const contentKeys = [
  "metadata",
  "dimensions",
  "layers",
  "keyframes",
  "activeLayerId",
  "activeKeyframeId",
  "fps",
] as const;

export type SavedDocument = Pick<TabDocument, (typeof contentKeys)[number]>;

interface SavedProjectSummary {
  id: string;
  name: string;
  savedAt: number;
}

export const useSaveStatus = create<{ message: string }>(() => ({
  message: "",
}));

const pending = new Map<string, Promise<boolean>>();

export function saveProject(
  id = useAppStore.getState().activeTabId,
): Promise<boolean> {
  if (!id) return Promise.resolve(false);
  const existing = pending.get(id);
  if (existing) return existing;
  const tab = currentTabs().find((item) => item.id === id);
  if (!tab) return Promise.resolve(false);
  const document = tab.document;
  const savedDocument: SavedDocument = {
    metadata: document.metadata,
    dimensions: document.dimensions,
    layers: document.layers,
    activeLayerId: document.activeLayerId,
    activeKeyframeId: document.activeKeyframeId,
    fps: document.fps,
    keyframes: document.keyframes.map((frame) =>
      frame.id === document.activeKeyframeId
        ? { ...frame, layers: document.layers }
        : frame,
    ),
  };

  useSaveStatus.setState({ message: "Saving…" });
  const write = (async () => {
    try {
      const db = await openProjectDatabase();
      try {
        const tx = db.transaction(
          ["savedProjects", "savedProjectIndex"],
          "readwrite",
        );
        await new Promise<void>((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
          try {
            tx.objectStore("savedProjects").put({
              id,
              document: savedDocument,
            });
            tx.objectStore("savedProjectIndex").put({
              id,
              name: document.metadata.name,
              savedAt: Date.now(),
            } satisfies SavedProjectSummary);
          } catch (error) {
            tx.abort();
            reject(error);
          }
        });
      } finally {
        db.close();
      }
      const latest = currentTabs().find((item) => item.id === id)?.document;
      if (
        !latest ||
        !contentKeys.every((key) => document[key] === latest[key]) ||
        document.past !== latest.past
      ) {
        useSaveStatus.setState({
          message:
            "Saved an earlier revision. Save again to keep newer changes.",
        });
        return false;
      }
      markTabSaved(id);
      useSaveStatus.setState({ message: "Saved in this browser" });
      return true;
    } catch {
      useSaveStatus.setState({
        message:
          "Could not save in this browser. Try again or export a project JSON file.",
      });
      return false;
    } finally {
      pending.delete(id);
    }
  })();
  pending.set(id, write);
  return write;
}

async function readSaved<T>(store: string, id?: string): Promise<T> {
  const db = await openProjectDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const records = db.transaction(store).objectStore(store);
      const request = id === undefined ? records.getAll() : records.get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

export async function listSavedProjects() {
  const projects = await readSaved<SavedProjectSummary[]>("savedProjectIndex");
  return projects.sort(
    (a, b) => b.savedAt - a.savedAt || a.id.localeCompare(b.id),
  );
}

export async function readSavedProject(id: string) {
  const record = await readSaved<{ document: SavedDocument } | undefined>(
    "savedProjects",
    id,
  );
  return record?.document;
}
