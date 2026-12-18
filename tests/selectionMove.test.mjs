import { test } from "node:test";
import assert from "node:assert/strict";
import { createSourceLoader } from "./loadSource.mjs";

const load = await createSourceLoader();
const { useAppStore: store } = await load("src/store/index.ts");
const { beginMove } = await load("src/utils/selectionMove.ts");
const state = store.getState;
function setup() {
  state().createNewProject(6, 1);
  state().updateLayerData(
    state().activeLayerId,
    new Uint8ClampedArray([120, 0, 45, 80, 0, 0].flatMap((a) => [0, 0, 0, a])),
  );
  state().setSelection(Uint8Array.of(1, 1, 0, 0, 0, 0));
}
function move(dx) {
  const { layers, selection, activeLayerId } = state();
  beginMove(
    layers.find((l) => l.id === activeLayerId).data,
    selection,
    6,
  ).commit(activeLayerId, dx, 0);
}
function check(expected) {
  assert.deepEqual(
    Array.from(state().layers[0].data).filter((_, i) => i % 4 === 3),
    expected,
  );
}
test("moves preserve gaps, covered colors and history", () => {
  setup();
  move(2);
  check([0, 0, 120, 80, 0, 0]);
  move(0);
  assert.equal(state().past.length, 1);
  move(1);
  check([0, 0, 45, 120, 0, 0]);
  state().undo();
  check([0, 0, 120, 80, 0, 0]);
  state().redo();
  move(2);
  check([0, 0, 45, 80, 0, 120]);
  assert.deepEqual([...state().selection], [0, 0, 0, 0, 0, 1]);
});
test("edits and reselection recapture current pixels", () => {
  for (const edit of [true, false]) {
    setup();
    move(2);
    if (edit) {
      const data = state().layers[0].data.slice();
      data[11] = 200;
      state().updateLayerData(state().activeLayerId, data);
    } else state().setSelection(state().selection.slice());
    move(2);
    check([0, 0, 0, 0, edit ? 200 : 120, 80]);
  }
});

test("switching layers, frames or documents ends the previous move", () => {
  for (const change of ["layer", "frame", "document"]) {
    setup();
    move(2);
    const id = state().activeLayerId;
    const frame = state().activeKeyframeId;
    if (change === "layer") {
      state().addLayer();
      state().setActiveLayer(id);
    } else if (change === "frame") {
      state().addKeyframe();
      state().selectKeyframe(frame);
    } else {
      setup();
      move(2);
      check([0, 0, 120, 80, 0, 0]);
      continue;
    }
    move(2);
    const data = state().layers.find((layer) => layer.id === id).data;
    assert.equal(data[23], 80);
  }
});
