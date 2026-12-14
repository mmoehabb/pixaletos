import { after } from "node:test";

export async function createSourceLoader() {
  if (process.versions.bun) {
    return (path) => import(new URL(path, new URL("../", import.meta.url)));
  }

  const { createServer } = await import("vite");
  const vite = await createServer({
    server: { middlewareMode: true, ws: false },
    appType: "custom",
    logLevel: "silent",
  });
  after(() => vite.close());
  return (path) => vite.ssrLoadModule("/" + path);
}
