import { useEffect, useRef } from "react";
import { useCanvasViewStore } from "../../store/canvasView";

export function TileGridSettingsDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { tileWidth, tileHeight, setPreferences } = useCanvasViewStore();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-labelledby="tile-grid-title"
      onClose={onClose}
      className="m-auto w-80 max-w-[calc(100%-2rem)] rounded-lg border border-white/10 bg-[#191c23] p-5 text-neutral-100 backdrop:bg-black/60"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = new FormData(form);
          setPreferences({
            tileWidth: Number(data.get("width")),
            tileHeight: Number(data.get("height")),
          });
          dialogRef.current?.close();
        }}
      >
        <h2 id="tile-grid-title" className="mb-4 text-lg font-semibold">
          Tile Grid Settings
        </h2>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm">
            Width (px)
            <input
              name="width"
              type="number"
              min="1"
              max={Number.MAX_SAFE_INTEGER}
              required
              defaultValue={tileWidth}
              className="mt-1 w-full rounded border border-white/20 bg-neutral-900 p-2"
            />
          </label>
          <label className="text-sm">
            Height (px)
            <input
              name="height"
              type="number"
              min="1"
              max={Number.MAX_SAFE_INTEGER}
              required
              defaultValue={tileHeight}
              className="mt-1 w-full rounded border border-white/20 bg-neutral-900 p-2"
            />
          </label>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="rounded px-3 py-2 hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded bg-indigo-600 px-3 py-2 hover:bg-indigo-500"
          >
            Apply
          </button>
        </div>
      </form>
    </dialog>
  );
}
