import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const root = resolve(import.meta.dirname, "..");
const fixtureDir = resolve(root, "tests", "filse");
const files = (await readdir(fixtureDir)).filter((file) => file.endsWith(".json"));

assert.ok(files.length > 0, "tests/filse should contain JSON fixtures");

const results = new Map();

for (const file of files) {
  const content = await readFile(resolve(fixtureDir, file), "utf8");
  const json = JSON.parse(content);
  const tree = renderValue(json);
  results.set(file, tree);
  assert.ok(countNodes(tree) > 0, `${file} should render at least one node`);
}

assert.equal(
  countKind(results.get("JSON 对象数组.json"), "table"),
  1,
  "root object array should render as a table"
);

assert.ok(
  countKind(results.get("复杂 JSON 结构.json"), "table") >= 6,
  "complex fixture should keep nested object arrays as nested tables"
);

assert.ok(
  countKind(results.get("混合类型 JSON.json"), "list") >= 2,
  "primitive arrays inside table cells should render as lists"
);

assert.ok(
  countKind(results.get("带有空值的 JSON.json"), "paragraph") >= 1,
  "null and primitive values should render as paragraph-like values"
);

console.log(`Render rule tests passed for ${files.length} fixtures.`);

function renderValue(value) {
  if (isPrimitive(value)) {
    return { kind: "paragraph", value };
  }

  if (Array.isArray(value)) {
    if (value.every(isPrimitive)) {
      return { kind: "list", items: value.map(formatValue) };
    }

    if (value.every(isPlainObject)) {
      const columns = collectColumns(value);
      return {
        kind: "table",
        columns,
        rows: value.map((row) =>
          Object.fromEntries(columns.map((column) => [column, renderValue(row[column])]))
        )
      };
    }

    return { kind: "list", items: value.map(renderValue) };
  }

  if (isPlainObject(value)) {
    return {
      kind: "group",
      children: Object.fromEntries(Object.entries(value).map(([key, child]) => [key, renderValue(child)]))
    };
  }

  return { kind: "paragraph", value: "" };
}

function collectColumns(rows) {
  const columns = [];
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!columns.includes(key)) {
        columns.push(key);
      }
    }
  }
  return columns;
}

function countKind(node, kind) {
  if (!node) {
    return 0;
  }

  let count = node.kind === kind ? 1 : 0;

  if (node.kind === "group") {
    for (const child of Object.values(node.children)) {
      count += countKind(child, kind);
    }
  }

  if (node.kind === "table") {
    for (const row of node.rows) {
      for (const child of Object.values(row)) {
        count += countKind(child, kind);
      }
    }
  }

  if (node.kind === "list") {
    for (const item of node.items) {
      if (typeof item === "object" && item !== null) {
        count += countKind(item, kind);
      }
    }
  }

  return count;
}

function countNodes(node) {
  return countKind(node, "paragraph") + countKind(node, "list") + countKind(node, "table") + countKind(node, "group");
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPrimitive(value) {
  return value === null || ["string", "number", "boolean"].includes(typeof value);
}

function formatValue(value) {
  return value === null ? "null" : String(value);
}
