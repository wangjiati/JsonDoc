import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const root = resolve(import.meta.dirname, "..");
const html = await readFile(resolve(root, "dist", "index.html"), "utf8");

for (const marker of [
  "id=\"documentView\"",
  "id=\"jsonEditor\"",
  "id=\"contextMenu\"",
  "id=\"inspectorWindow\"",
  "id=\"statusValidation\"",
  "id=\"showDocumentViewButton\"",
  "id=\"showSourceViewButton\"",
  "CodeMirror",
  "renderContainerInsertPanel",
  "pasteJsonBelowActiveNode",
  "renameTableColumn",
  "sanitizeHtml"
]) {
  assert.ok(html.includes(marker), `dist/index.html should include ${marker}`);
}

assert.ok(!html.includes("./build/app.js"), "offline HTML should inline the bundled app");
assert.ok(!html.includes("./src/styles.css"), "offline HTML should inline styles");

console.log("Offline smoke test passed.");
