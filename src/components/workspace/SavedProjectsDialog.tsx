import { useEffect, useState } from "react";
import { listSavedProjects, readSavedProject } from "../../store/savedProjects";
import { reopenSavedProject } from "../../store/workspace";

export function SavedProjectsDialog({ onClose }: { onClose: () => void }) {
  const [projects, setProjects] =
    useState<Awaited<ReturnType<typeof listSavedProjects>>>();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listSavedProjects()
      .then((items) => {
        if (!cancelled) setProjects(items);
      })
      .catch(() => {
        if (!cancelled)
          setError("Could not read saved projects in this browser.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const open = async (id: string) => {
    setOpening(true);
    setError("");
    try {
      const document = await readSavedProject(id);
      if (!document) throw new Error("Missing saved project");
      reopenSavedProject(id, document);
      onClose();
    } catch {
      setError("Could not open this saved project.");
      setOpening(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-black/70 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="saved-projects-title"
        className="w-full max-w-md rounded-lg border border-white/10 bg-[#191c23] p-5"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !opening) onClose();
        }}
      >
        <h2 id="saved-projects-title" className="font-semibold text-white">
          Open Saved Project
        </h2>
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-300">
            {error}
          </p>
        )}
        {!projects && !error && (
          <p role="status" className="mt-3 text-sm">
            Loading…
          </p>
        )}
        {projects?.length === 0 && (
          <p className="mt-3 text-sm">No projects saved in this browser yet.</p>
        )}
        {!!projects?.length && (
          <ul className="mt-3 max-h-72 overflow-auto text-sm">
            {projects.map(({ id, name, savedAt }) => (
              <li key={id}>
                <button
                  type="button"
                  disabled={opening}
                  onClick={() => void open(id)}
                  className="flex w-full flex-wrap justify-between gap-x-3 rounded px-2 py-2 text-left hover:bg-white/10"
                >
                  <span className="min-w-0 break-words">
                    {name || "Untitled Project"}
                  </span>
                  <span className="text-xs text-neutral-400">
                    {new Date(savedAt).toLocaleString()}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex justify-end">
          <button
            autoFocus
            type="button"
            disabled={opening}
            className="rounded px-3 py-2 text-sm hover:bg-white/10"
            onClick={onClose}
          >
            Cancel
          </button>
        </div>
      </section>
    </div>
  );
}
