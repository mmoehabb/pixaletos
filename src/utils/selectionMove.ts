import { useAppStore } from "../store";

// Packed triples of pixel index, selected RGBA and covered RGBA.
// Transparent gaps belong to the outline only.
type Payload = Uint32Array;
let retained: Payload | null = null;

useAppStore.subscribe((next, prev) => {
  if (
    next.selection !== prev.selection ||
    next.activeLayerId !== prev.activeLayerId ||
    next.activeKeyframeId !== prev.activeKeyframeId ||
    next.activeTabId !== prev.activeTabId ||
    (next.layers !== prev.layers &&
      next.layers.find((l) => l.id === next.activeLayerId)?.data !==
        prev.layers.find((l) => l.id === prev.activeLayerId)?.data)
  )
    retained = null;
});

function words(data: Uint8ClampedArray) {
  return new Uint32Array(data.buffer, data.byteOffset, data.length / 4);
}

export function beginMove(
  data: Uint8ClampedArray,
  mask: Uint8Array,
  width: number,
) {
  const original = words(data);
  const background = data.slice();
  const base = words(background);
  let pixels = retained;
  if (!pixels) {
    let size = 0;
    for (let i = 0; i < mask.length; i++)
      if (mask[i] && data[i * 4 + 3]) size += 3;
    pixels = new Uint32Array(size);
    for (let i = 0, j = 0; i < mask.length; i++) {
      if (!mask[i] || !data[i * 4 + 3]) continue;
      pixels[j++] = i;
      pixels[j++] = original[i];
      j++;
    }
  }
  for (let j = 0; j < pixels.length; j += 3) base[pixels[j]] = pixels[j + 2];

  function destination(i: number, dx: number, dy: number) {
    const x = (i % width) + dx;
    const index = i + dx + dy * width;
    return x >= 0 && x < width && index >= 0 && index < mask.length
      ? index
      : -1;
  }

  return {
    background,
    preview(target: Uint8ClampedArray, dx: number, dy: number) {
      const out = words(target);
      out.fill(0);
      for (let j = 0; j < pixels.length; j += 3) {
        const i = destination(pixels[j], dx, dy);
        if (i >= 0) out[i] = pixels[j + 1];
      }
    },
    commit(id: string, dx: number, dy: number) {
      if (!dx && !dy) return;
      const shifted = new Uint8Array(mask.length);
      for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        const dest = destination(i, dx, dy);
        if (dest >= 0) shifted[dest] = 1;
      }
      const moved = new Uint32Array(pixels.length);
      let n = 0;
      for (let j = 0; j < pixels.length; j += 3) {
        const i = destination(pixels[j], dx, dy);
        if (i < 0) continue;
        moved[n++] = i;
        moved[n++] = pixels[j + 1];
        moved[n++] = base[i];
      }
      const after = moved.subarray(0, n);
      const before = pixels;
      useAppStore.getState().executeCommand({
        name: "Tool: move",
        undo: () => place(id, after, before, mask),
        redo: () => place(id, before, after, shifted),
      });
    },
  };
}

function place(id: string, from: Payload, to: Payload, mask: Uint8Array) {
  const state = useAppStore.getState();
  const data = state.layers.find((l) => l.id === id)?.data.slice();
  if (!data) return;
  const out = words(data);
  // Restore everything first so overlapping moves work in both directions.
  for (let j = 0; j < from.length; j += 3) out[from[j]] = from[j + 2];
  for (let j = 0; j < to.length; j += 3) out[to[j]] = to[j + 1];
  state.updateLayerData(id, data);
  state.setSelection(mask);
  if (state.activeLayerId === id) retained = to;
}
