// Use the native runner hooks so Bun scopes teardown to the current test file.
const runner = await (process.versions.bun
  ? import("bun:test")
  : import("node:test"));

export const test = runner.test;
export const after = runner.afterAll ?? runner.after;
