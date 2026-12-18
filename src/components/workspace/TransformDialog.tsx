import { useState, type FormEvent } from "react";
import { useAppStore } from "../../store";
import { offsetImage, resizeCanvas, scaleImage } from "../../utils/transforms";
import type { Command, Keyframe, Layer } from "../../types";

export type TransformMode = "canvas" | "scale" | "crop" | "offset";

function cloneLayers(layers: Layer[]): Layer[] {
  return layers.map((layer) => ({
    ...layer,
    data: new Uint8ClampedArray(layer.data),
  }));
}

function cloneKeyframes(keyframes: Keyframe[]): Keyframe[] {
  return keyframes.map((kf) => ({
    ...kf,
    layers: cloneLayers(kf.layers),
  }));
}

export function TransformDialog({
  mode,
  onClose,
}: {
  mode: TransformMode;
  onClose: () => void;
}) {
  const store = useAppStore();
  const [width, setWidth] = useState(store.dimensions.width);
  const [height, setHeight] = useState(store.dimensions.height);
  const [x, setX] = useState(0);
  const [y, setY] = useState(0);
  const [horizontal, setHorizontal] = useState("0");
  const [vertical, setVertical] = useState("0");
  const offsetX = Number(horizontal);
  const offsetY = Number(vertical);
  const isOffset = mode === "offset";
  const validOffset =
    horizontal !== "" &&
    vertical !== "" &&
    Number.isSafeInteger(offsetX) &&
    Number.isSafeInteger(offsetY);
  const title = {
    canvas: "Canvas Size",
    scale: "Scale Image",
    crop: "Crop Image",
    offset: "Offset Image",
  }[mode];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isOffset) {
      if (!validOffset) return;
      const { dimensions } = useAppStore.getState();
      if (
        offsetX % dimensions.width === 0 &&
        offsetY % dimensions.height === 0
      ) {
        onClose();
        return;
      }
    } else if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width < 1 ||
      height < 1 ||
      width > 4096 ||
      height > 4096
    )
      return;
    if (
      mode === "crop" &&
      (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0)
    )
      return;

    store.updateCurrentKeyframe();
    const freshStore = useAppStore.getState();

    const before = {
      dimensions: { ...freshStore.dimensions },
      layers: cloneLayers(freshStore.layers),
      keyframes: cloneKeyframes(freshStore.keyframes),
      activeLayerId: freshStore.activeLayerId,
      activeKeyframeId: freshStore.activeKeyframeId,
    };

    const afterKeyframes = before.keyframes.map((kf) => {
      const kfAfterLayers = isOffset
        ? offsetImage(kf.layers, before.dimensions, offsetX, offsetY)
        : mode === "scale"
          ? scaleImage(kf.layers, before.dimensions, width, height)
          : resizeCanvas(
              kf.layers,
              before.dimensions,
              width,
              height,
              mode === "crop" ? -x : 0,
              mode === "crop" ? -y : 0,
            );
      return { ...kf, layers: kfAfterLayers };
    });

    // We also need to get the afterLayers for the currently active keyframe to display
    const activeKf =
      afterKeyframes.find((k) => k.id === freshStore.activeKeyframeId) ||
      afterKeyframes[0];
    const afterLayers = activeKf ? cloneLayers(activeKf.layers) : [];

    const after = {
      dimensions: isOffset ? before.dimensions : { width, height },
      layers: afterLayers,
      keyframes: afterKeyframes,
      activeLayerId: before.activeLayerId,
      activeKeyframeId: before.activeKeyframeId,
    };
    const apply = (snapshot: typeof before) =>
      useAppStore
        .getState()
        .replaceCanvas(
          snapshot.dimensions,
          cloneLayers(snapshot.layers),
          cloneKeyframes(snapshot.keyframes),
          snapshot.activeLayerId,
          snapshot.activeKeyframeId,
        );
    const command: Command = {
      name: title,
      undo: () => apply(before),
      redo: () => apply(after),
    };
    store.executeCommand(command);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="transform-title"
      onKeyDown={(event) => {
        if (isOffset && event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-lg border border-white/10 bg-[#191c23] p-5 shadow-2xl"
      >
        <h2 id="transform-title" className="text-lg font-semibold text-white">
          {title}
        </h2>
        <p className="mt-1 text-sm text-neutral-400">
          {isOffset
            ? "Pixels wrap around the edges. Positive values move right and down."
            : mode === "scale"
              ? "Pixels are scaled with nearest-neighbor sampling."
              : "Transparent pixels fill any newly exposed canvas area."}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3">
          {isOffset ? (
            <>
              <label className="text-sm text-neutral-300">
                Horizontal (px)
                <input
                  autoFocus
                  type="number"
                  step="1"
                  required
                  value={horizontal}
                  onChange={(event) => setHorizontal(event.target.value)}
                  className="mt-1 w-full rounded border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-white"
                />
              </label>
              <label className="text-sm text-neutral-300">
                Vertical (px)
                <input
                  type="number"
                  step="1"
                  required
                  value={vertical}
                  onChange={(event) => setVertical(event.target.value)}
                  className="mt-1 w-full rounded border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-white"
                />
              </label>
            </>
          ) : (
            <>
              <label className="text-sm text-neutral-300">
                Width
                <input
                  autoFocus
                  type="number"
                  min="1"
                  max="4096"
                  value={width}
                  onChange={(e) => setWidth(Number(e.target.value))}
                  className="mt-1 w-full rounded border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-white"
                />
              </label>
              <label className="text-sm text-neutral-300">
                Height
                <input
                  type="number"
                  min="1"
                  max="4096"
                  value={height}
                  onChange={(e) => setHeight(Number(e.target.value))}
                  className="mt-1 w-full rounded border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-white"
                />
              </label>
            </>
          )}
          {mode === "crop" && (
            <>
              <label className="text-sm text-neutral-300">
                Left
                <input
                  type="number"
                  min="0"
                  value={x}
                  onChange={(e) => setX(Number(e.target.value))}
                  className="mt-1 w-full rounded border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-white"
                />
              </label>
              <label className="text-sm text-neutral-300">
                Top
                <input
                  type="number"
                  min="0"
                  value={y}
                  onChange={(e) => setY(Number(e.target.value))}
                  className="mt-1 w-full rounded border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-white"
                />
              </label>
            </>
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          {isOffset && (
            <button
              type="button"
              onClick={() => {
                setHorizontal(String(Math.floor(store.dimensions.width / 2)));
                setVertical(String(Math.floor(store.dimensions.height / 2)));
              }}
              className="mr-auto rounded px-3 py-1.5 text-sm text-neutral-300 hover:bg-white/10"
            >
              Half Tile
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded px-3 py-1.5 text-sm text-neutral-300 hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isOffset && !validOffset}
            className="rounded bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
          >
            Apply
          </button>
        </div>
      </form>
    </div>
  );
}
