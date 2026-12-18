// Run against the local Vite dev server.
import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:5173");
  const canvas = page.locator('[aria-label="Pixel canvas"]');
  await canvas.waitFor();
  await page.evaluate(async () => {
    const { useAppStore } = await import("/src/store/index.ts");
    const state = useAppStore.getState();
    state.createNewProject(16, 16);
    const data = new Uint8ClampedArray(16 * 16 * 4);
    data.set([1, 0, 0, 255], 4);
    data.set([2, 0, 0, 255, 3, 0, 0, 255], 20);
    state.updateLayerData(useAppStore.getState().activeLayerId, data);
    state.setSelection(new Uint8Array(256).fill(1, 1, 3));
    state.setTool("move");
    state.setZoom(10);
  });
  await page.waitForTimeout(300);
  const { x, y, width } = await canvas.boundingBox();
  const z = width / 16;
  for (const start of [1, 5]) {
    await page.mouse.move(x + z * (start + 0.5), y + z / 2);
    await page.mouse.down();
    await page.mouse.move(x + z * (start + 4.5), y + z / 2, { steps: 4 });
    await page.mouse.up();
  }
  const pixels = await page.evaluate(async () => {
    const { useAppStore } = await import("/src/store/index.ts");
    return Array.from(useAppStore.getState().layers[0].data)
      .filter((_, i) => i % 4 === 0)
      .slice(0, 11);
  });
  assert.deepEqual(pixels, [0, 0, 0, 0, 0, 2, 3, 0, 0, 1, 0]);
} finally {
  await browser.close();
}
