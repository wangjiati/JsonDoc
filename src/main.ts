import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, basicSetup, minimalSetup } from "codemirror";
import { json } from "@codemirror/lang-json";
import { javascript } from "@codemirror/lang-javascript";
import { java as javaLanguage } from "@codemirror/lang-java";
import { cpp as cppLanguage } from "@codemirror/lang-cpp";
import { StreamLanguage } from "@codemirror/language";
import { csharp as csharpMode } from "@codemirror/legacy-modes/mode/clike";

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
type JsonObject = { [key: string]: JsonValue };
type JsonPath = Array<string | number>;

type AlignMode = "left" | "center" | "right";
type FieldTemplate = "text" | "list" | "table" | "object" | "image" | "file" | "html" | "code";
type InsertPosition = "before" | "after" | "child";
type MoveDirection = "up" | "down";
const COLLAPSE_STORAGE_KEY = "jsondoc.collapsedNodeIds";
const SHOW_TYPE_STORAGE_KEY = "jsondoc.showTypeIcons";
const INDENT_STORAGE_KEY = "jsondoc.useIndent";
const SOURCE_WIDTH_STORAGE_KEY = "jsondoc.sourceWidth";
const SOURCE_COLLAPSED_STORAGE_KEY = "jsondoc.sourceCollapsed";
const DRAFT_STORAGE_KEY = "jsondoc.draft";
const INDENT_BASE_CH = 8;
const INDENT_STEP_CH = 4;
const DEFAULT_SOURCE_WIDTH = 420;
const MIN_SOURCE_WIDTH = 300;
const MAX_SOURCE_WIDTH = 760;
const FIELD_TEMPLATES: Array<[FieldTemplate, string]> = [
  ["text", "文本"],
  ["list", "列表"],
  ["table", "表格"],
  ["object", "对象"],
  ["image", "图片"],
  ["file", "附件"],
  ["html", "HTML"],
  ["code", "代码"]
];

interface BaseNode {
  id: string;
  type: string;
  path: JsonPath;
  depth: number;
}

interface HeadingNode extends BaseNode {
  type: "heading";
  text: string;
  level: number;
}

interface ParagraphNode extends BaseNode {
  type: "paragraph";
  value: JsonPrimitive;
}

interface ListNode extends BaseNode {
  type: "list";
  items: string[];
  values: JsonPrimitive[];
}

interface TableNode extends BaseNode {
  type: "table";
  columns: string[];
  rows: JsonObject[];
}

interface ImageNode extends BaseNode {
  type: "image";
  data: JsonObject;
}

interface FileNode extends BaseNode {
  type: "file";
  data: JsonObject;
}

interface HtmlNode extends BaseNode {
  type: "html";
  data: JsonObject;
}

interface CodeNode extends BaseNode {
  type: "code";
  data: JsonObject;
}

interface UnknownNode extends BaseNode {
  type: "unknown";
  value: JsonValue;
}

type DocNode =
  | HeadingNode
  | ParagraphNode
  | ListNode
  | TableNode
  | ImageNode
  | FileNode
  | HtmlNode
  | CodeNode
  | UnknownNode;

interface AppState {
  sourceText: string;
  jsonValue: JsonValue | undefined;
  docNodes: DocNode[];
  selectedNodeId: string | undefined;
  quickInsertNodeId: string | undefined;
  quickInsertCommand: string;
  selectedListIndex: number | undefined;
  selectedRowIndex: number | undefined;
  selectedColumn: string | undefined;
  searchQuery: string;
  searchMatches: string[];
  searchIndex: number;
  collapsedNodeIds: Set<string>;
  undoStack: string[];
  redoStack: string[];
  validationMessages: string[];
  inspectorClosed: boolean;
  inspectorMinimized: boolean;
  showTypeIcons: boolean;
  useIndent: boolean;
  sourceWidth: number;
  sourceCollapsed: boolean;
  contextMenuNodeId: string | undefined;
  draggedNodeId: string | undefined;
  dirty: boolean;
  error: string;
}

const exampleJson: JsonObject = {
  项目概述: {
    标题: "JsonDoc 示例文档",
    摘要: "这是一个把 JSON 渲染为类 Word 文档的编辑器原型。",
    目标: ["降低 JSON 编辑门槛", "提供文档化预览", "支持离线单页运行"],
    计划: ["1. 完成文档渲染", "2. 支持基础编辑", "3. 支持图片和附件"],
    成员: [
      { 姓名: "Alice", 职责: "产品", 状态: "进行中" },
      { 姓名: "Bob", 职责: "开发", 状态: "进行中" }
    ],
    插图: {
      "::img": {
        content:
          "PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0ODAiIGhlaWdodD0iMjQwIiB2aWV3Qm94PSIwIDAgNDgwIDI0MCI+PHJlY3Qgd2lkdGg9IjQ4MCIgaGVpZ2h0PSIyNDAiIGZpbGw9IiNlOGVmZWQiLz48cmVjdCB4PSI1MCIgeT0iNDgiIHdpZHRoPSIzODAiIGhlaWdodD0iMTQ0IiByeD0iMTIiIGZpbGw9IiMyNDZiNWYiLz48dGV4dCB4PSIyNDAiIHk9IjEyOCIgZm9udC1mYW1pbHk9IkFyaWFsIiBmb250LXNpemU9IjMyIiBmaWxsPSJ3aGl0ZSIgdGV4dC1hbmNob3I9Im1pZGRsZSI+SnNvbkRvYzwvdGV4dD48L3N2Zz4=",
        mime: "image/svg+xml",
        ext: "svg",
        name: "jsondoc.svg",
        displayScale: 70,
        align: "center",
        description: "图片对象支持显示比例和对齐方式。"
      }
    },
    附件: {
      "::file": {
        content: "SGVsbG8gSnNvbkRvYw==",
        mime: "text/plain",
        ext: "txt",
        name: "hello.txt",
        description: "示例文本附件"
      }
    },
    HTML片段: {
      "::html": {
        content:
          "<p><strong>HTML 对象</strong>可以补充普通 JSON 难以表达的排版。</p><ul><li>只允许安全标签</li><li>脚本会被移除</li></ul>",
        description: "HTML 对象示例"
      }
    },
    代码片段: {
      "::code": {
        language: "ts",
        content:
          "type User = { name: string };\n\nfunction greet(user: User): string {\n  return `Hello, ${user.name}`;\n}",
        description: "TypeScript 代码示例"
      }
    },
    全部类型示例: {
      文本: "这是一段普通文本",
      数字: 1024,
      布尔值: true,
      空值: null,
      列表: ["第一项", "第二项", "第三项"],
      表格: [
        { 名称: "A", 数量: 1, 启用: true },
        { 名称: "B", 数量: 2, 启用: false }
      ],
      对象: {
        子字段: "对象内部字段"
      },
      图片: {
        "::img": {
          content:
            "PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMjAiIGhlaWdodD0iMTYwIiB2aWV3Qm94PSIwIDAgMzIwIDE2MCI+PHJlY3Qgd2lkdGg9IjMyMCIgaGVpZ2h0PSIxNjAiIGZpbGw9IiNmMGYzZjgiLz48Y2lyY2xlIGN4PSI5MCIgY3k9IjgwIiByPSI0MCIgZmlsbD0iIzI0NmI1ZiIvPjx0ZXh0IHg9IjE3NSIgeT0iODgiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIyNCIgZmlsbD0iIzFlMjQyYiI+SW1hZ2U8L3RleHQ+PC9zdmc+",
          mime: "image/svg+xml",
          ext: "svg",
          name: "sample.svg",
          displayScale: 80,
          align: "left",
          description: "图片类型示例"
        }
      },
      附件: {
        "::file": {
          content: "U2FtcGxlIGZpbGU=",
          mime: "text/plain",
          ext: "txt",
          name: "sample.txt",
          description: "附件类型示例"
        }
      },
      HTML: {
        "::html": {
          content: "<p><strong>HTML</strong> 类型示例</p>",
          description: "HTML 类型示例"
        }
      },
      代码: {
        "::code": {
          language: "java",
          content: "class Hello {\n  public static void main(String[] args) {\n    System.out.println(\"Hello\");\n  }\n}",
          description: "Java 代码示例"
        }
      }
    }
  }
};

const state: AppState = {
  sourceText: "",
  jsonValue: undefined,
  docNodes: [],
  selectedNodeId: undefined,
  quickInsertNodeId: undefined,
  quickInsertCommand: "",
  selectedListIndex: undefined,
  selectedRowIndex: undefined,
  selectedColumn: undefined,
  searchQuery: "",
  searchMatches: [],
  searchIndex: -1,
  collapsedNodeIds: loadCollapsedNodeIds(),
  undoStack: [],
  redoStack: [],
  validationMessages: [],
  inspectorClosed: true,
  inspectorMinimized: false,
  showTypeIcons: loadShowTypeIcons(),
  useIndent: loadUseIndent(),
  sourceWidth: loadSourceWidth(),
  sourceCollapsed: loadSourceCollapsed(),
  contextMenuNodeId: undefined,
  draggedNodeId: undefined,
  dirty: false,
  error: ""
};

const jsonInput = query<HTMLTextAreaElement>("#jsonInput");
const jsonEditorHost = query<HTMLElement>("#jsonEditor");
const menuBar = query<HTMLElement>(".menubar");
const workspace = query<HTMLElement>(".workspace");
const documentView = query<HTMLElement>("#documentView");
const outlineView = query<HTMLElement>("#outlineView");
const outlineStatus = query<HTMLElement>("#outlineStatus");
const parseError = query<HTMLElement>("#parseError");
const nodeCount = query<HTMLElement>("#nodeCount");
const statusPath = query<HTMLElement>("#statusPath");
const statusType = query<HTMLElement>("#statusType");
const statusNodes = query<HTMLElement>("#statusNodes");
const statusValidation = query<HTMLElement>("#statusValidation");
const statusSource = query<HTMLElement>("#statusSource");
const contextMenu = query<HTMLElement>("#contextMenu");
const confirmDialog = query<HTMLElement>("#confirmDialog");
const confirmDialogTitle = query<HTMLElement>("#confirmDialogTitle");
const confirmDialogMessage = query<HTMLElement>("#confirmDialogMessage");
const confirmCancelButton = query<HTMLButtonElement>("#confirmCancelButton");
const confirmOkButton = query<HTMLButtonElement>("#confirmOkButton");
const toast = query<HTMLElement>("#toast");
const searchInput = query<HTMLInputElement>("#searchInput");
const prevMatchButton = query<HTMLButtonElement>("#prevMatchButton");
const nextMatchButton = query<HTMLButtonElement>("#nextMatchButton");
const expandAllButton = query<HTMLButtonElement>("#expandAllButton");
const collapseAllButton = query<HTMLButtonElement>("#collapseAllButton");
const sourceStatus = query<HTMLElement>("#sourceStatus");
const inspector = query<HTMLElement>("#inspector");
const newDocumentButton = query<HTMLButtonElement>("#newDocumentButton");
const loadExampleButton = query<HTMLButtonElement>("#loadExampleButton");
const importButton = query<HTMLButtonElement>("#importButton");
const importInput = query<HTMLInputElement>("#importInput");
const undoButton = query<HTMLButtonElement>("#undoButton");
const redoButton = query<HTMLButtonElement>("#redoButton");
const formatButton = query<HTMLButtonElement>("#formatButton");
const pasteJsonBelowButton = query<HTMLButtonElement>("#pasteJsonBelowButton");
const copyButton = query<HTMLButtonElement>("#copyButton");
const showTypeToggle = query<HTMLInputElement>("#showTypeToggle");
const indentToggle = query<HTMLInputElement>("#indentToggle");
const sourceCollapsedToggle = query<HTMLInputElement>("#sourceCollapsedToggle");
const sourcePane = query<HTMLElement>(".source-pane");
const sourceResizeHandle = query<HTMLElement>("#sourceResizeHandle");
const showDocumentViewButton = query<HTMLButtonElement>("#showDocumentViewButton");
const showSourceViewButton = query<HTMLButtonElement>("#showSourceViewButton");
const openInspectorButton = query<HTMLButtonElement>("#openInspectorButton");
const downloadButton = query<HTMLButtonElement>("#downloadButton");
const inspectorWindow = query<HTMLElement>("#inspectorWindow");
const inspectorHandle = query<HTMLElement>("#inspectorHandle");
const inspectorTitle = query<HTMLElement>("#inspectorHandle h2");
const minimizeInspectorButton = query<HTMLButtonElement>("#minimizeInspectorButton");
const closeInspectorButton = query<HTMLButtonElement>("#closeInspectorButton");

let sourceEditor: EditorView | undefined;
let syncingSourceEditor = false;
let pendingConfirmAction: (() => void) | undefined;
let sourceParseTimer: ReturnType<typeof setTimeout> | undefined;
let pendingSourceText: { text: string; dirty: boolean } | undefined;
const codeEditorViews: EditorView[] = [];
const inspectorEditorViews: EditorView[] = [];

inspectorTitle.textContent = "属性";
initializeSourceEditor();
applySourceLayout();
setMobileView("document");
enableSourceResize();
enableMenus();

newDocumentButton.addEventListener("click", () => {
  confirmIfDirty("新建文档", "当前文档有未保存的改动，是否放弃并新建空白文档？", () => {
    setSelectedNode(undefined);
    setSourceText("{}", false, true);
  });
});

loadExampleButton.addEventListener("click", () => {
  confirmIfDirty("加载示例", "当前文档有未保存的改动，是否放弃并加载示例？", () => {
    setSourceText(JSON.stringify(exampleJson, null, 2), false, true);
  });
});

importButton.addEventListener("click", () => {
  confirmIfDirty("打开文件", "当前文档有未保存的改动，是否放弃并打开新文件？", () => {
    importInput.click();
  });
});

importInput.addEventListener("change", async () => {
  const file = importInput.files?.[0];

  if (!file) {
    return;
  }

  const text = await file.text();
  setSourceText(text, false, true);
  importInput.value = "";
});

undoButton.addEventListener("click", () => {
  undo();
});

redoButton.addEventListener("click", () => {
  redo();
});

formatButton.addEventListener("click", () => {
  if (!state.jsonValue) {
    return;
  }
  setSourceText(JSON.stringify(state.jsonValue, null, 2), state.dirty, true);
});

pasteJsonBelowButton.addEventListener("click", () => {
  void pasteJsonBelowActiveNode();
});

copyButton.addEventListener("click", async () => {
  if (!state.jsonValue) {
    return;
  }

  const text = JSON.stringify(state.jsonValue, null, 2);

  try {
    await navigator.clipboard.writeText(text);
  } catch {
    jsonInput.focus();
    jsonInput.select();
    document.execCommand("copy");
  }
});

showTypeToggle.checked = state.showTypeIcons;
showTypeToggle.addEventListener("change", () => {
  state.showTypeIcons = showTypeToggle.checked;
  saveShowTypeIcons();
  render();
});

indentToggle.checked = state.useIndent;
indentToggle.addEventListener("change", () => {
  state.useIndent = indentToggle.checked;
  saveUseIndent();
  render();
});

sourceCollapsedToggle.checked = state.sourceCollapsed;
sourceCollapsedToggle.addEventListener("change", () => {
  state.sourceCollapsed = sourceCollapsedToggle.checked;
  saveSourceCollapsed();
  applySourceLayout();
});

showDocumentViewButton.addEventListener("click", () => {
  setMobileView("document");
});

showSourceViewButton.addEventListener("click", () => {
  setMobileView("source");
});

openInspectorButton.addEventListener("click", () => {
  state.inspectorClosed = false;
  state.inspectorMinimized = false;
  updateInspectorWindowState();
});

minimizeInspectorButton.addEventListener("click", () => {
  state.inspectorMinimized = !state.inspectorMinimized;
  updateInspectorWindowState();
});

closeInspectorButton.addEventListener("click", () => {
  state.inspectorClosed = true;
  updateInspectorWindowState();
});

confirmCancelButton.addEventListener("click", () => {
  closeConfirmDialog();
});

confirmOkButton.addEventListener("click", () => {
  const action = pendingConfirmAction;
  closeConfirmDialog();
  action?.();
});

confirmDialog.addEventListener("click", (event) => {
  if (event.target === confirmDialog) {
    closeConfirmDialog();
  }
});

downloadButton.addEventListener("click", () => {
  downloadCurrentJson();
});

function downloadCurrentJson(): void {
  if (!state.jsonValue) {
    return;
  }
  const blob = new Blob([JSON.stringify(state.jsonValue, null, 2)], {
    type: "application/json;charset=utf-8"
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = suggestedFileName();
  link.click();
  URL.revokeObjectURL(url);
  clearDraft();
  state.dirty = false;
  render();
  showToast(`已保存：${link.download}`, "success");
}

function suggestedFileName(): string {
  const firstHeading = state.docNodes.find((node) => node.type === "heading");

  if (firstHeading && firstHeading.type === "heading") {
    const cleaned = firstHeading.text.replace(/[\\/:*?"<>|]/g, "").trim();

    if (cleaned) {
      return `${cleaned}.json`;
    }
  }

  return "jsondoc.json";
}

enableInspectorDrag();

searchInput.addEventListener("input", () => {
  state.searchQuery = searchInput.value.trim();
  refreshSearchMatches();
  render();
});

searchInput.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    searchInput.value = "";
    state.searchQuery = "";
    refreshSearchMatches();
    render();
    searchInput.blur();
  }
});

prevMatchButton.addEventListener("click", () => {
  goToSearchMatch(-1);
});

nextMatchButton.addEventListener("click", () => {
  goToSearchMatch(1);
});

expandAllButton.addEventListener("click", () => {
  state.collapsedNodeIds.clear();
  saveCollapsedNodeIds();
  render();
});

collapseAllButton.addEventListener("click", () => {
  state.collapsedNodeIds = new Set(
    state.docNodes.filter(isCollapsible).map((node) => node.id)
  );
  saveCollapsedNodeIds();
  render();
});

jsonInput.addEventListener("input", () => {
  scheduleSourceParse(jsonInput.value, true);
});

jsonInput.addEventListener("blur", flushSourceParse);
jsonEditorHost.addEventListener("focusout", (event) => {
  if (!jsonEditorHost.contains(event.relatedTarget)) {
    flushSourceParse();
  }
});

outlineView.addEventListener("click", (event) => {
  const target = event.target as HTMLElement | null;
  const item = target?.closest<HTMLElement>("[data-outline-id]");

  if (!item) {
    return;
  }

  const node = getNode(item.dataset.outlineId);

  if (!node) {
    return;
  }

  revealNode(node);
  setSelectedNode(node.id);
  render();
  requestAnimationFrame(() => scrollNodeIntoView(node.id));
});

documentView.addEventListener("click", (event) => {
  const target = event.target as HTMLElement | null;
  const quickInsertButton = target?.closest<HTMLButtonElement>("[data-quick-insert-template]");

  if (quickInsertButton) {
    event.stopPropagation();
    insertQuickObjectAfterNode(
      quickInsertButton.dataset.quickInsertNodeId,
      quickInsertButton.dataset.quickInsertTemplate as FieldTemplate | undefined
    );
    return;
  }

  const quickInsertLine = target?.closest<HTMLElement>("[data-quick-insert-line-id]");

  if (quickInsertLine) {
    event.stopPropagation();
    setQuickInsertLine(quickInsertLine.dataset.quickInsertLineId);
    quickInsertLine.focus();
    return;
  }

  const propertyButton = target?.closest<HTMLButtonElement>("[data-property-id]");

  if (propertyButton) {
    event.stopPropagation();
    openPropertyPopover(propertyButton.dataset.propertyId, propertyButton.getBoundingClientRect());
    return;
  }

  const contextButton = target?.closest<HTMLButtonElement>("[data-context-menu-id]");

  if (contextButton) {
    event.stopPropagation();
    openNodeContextMenu(contextButton.dataset.contextMenuId, contextButton.getBoundingClientRect());
    return;
  }

  const collapseButton = target?.closest<HTMLButtonElement>("[data-collapse-id]");

  if (collapseButton) {
    toggleCollapse(collapseButton.dataset.collapseId);
    return;
  }

  const nodeElement = target?.closest<HTMLElement>("[data-node-id]");
  const editElement = target?.closest<HTMLElement>("[data-edit-kind]");

  if (!nodeElement) {
    setSelectedNode(undefined);
    setQuickInsertLine(undefined);
    return;
  }

  setQuickInsertLine(undefined);
  setSelectedNode(
    nodeElement.dataset.nodeId,
    optionalNumber(editElement?.dataset.index),
    optionalNumber(editElement?.dataset.rowIndex),
    editElement?.dataset.column
  );
});

documentView.addEventListener("focusin", (event) => {
  const target = event.target as HTMLElement | null;
  const quickInsertLine = target?.closest<HTMLElement>("[data-quick-insert-line-id]");

  if (quickInsertLine) {
    setQuickInsertLine(quickInsertLine.dataset.quickInsertLineId);
  }
});

contextMenu.addEventListener("click", (event) => {
  const target = event.target as HTMLElement | null;
  const actionButton = target?.closest<HTMLButtonElement>("[data-context-action]");

  if (actionButton) {
    runContextMenuAction(actionButton);
  }
});

document.addEventListener("click", (event) => {
  const target = event.target as Node | null;

  if (target && !contextMenu.contains(target)) {
    closeContextMenu();
  }
});

documentView.addEventListener("input", (event) => {
  const target = event.target as HTMLElement | null;

  if (!target?.dataset.editKind || !state.jsonValue) {
    return;
  }

  const node = getNode(target.dataset.nodeId);

  if (!node) {
    return;
  }

  const editedText = readEditableText(target);
  let handled = false;

  if (target.dataset.editKind === "paragraph") {
    const original = node.type === "paragraph" ? node.value : "";
    updateJsonAtPath(node.path, parseEditedValue(original, editedText));
    handled = true;
  }

  if (target.dataset.editKind === "list-item") {
    const index = Number(target.dataset.index);
    const original = node.type === "list" ? node.values[index] : "";
    const editedText = readEditableText(target);
    const ordered = node.type === "list" && isNumberedList(node.values);
    const storedText = ordered ? applyOrderedPrefix(index, editedText) : editedText;
    updateJsonAtPath([...node.path, index], parseEditedValue(original, storedText));
    handled = true;
  }

  if (target.dataset.editKind === "table-cell") {
    const rowIndex = Number(target.dataset.rowIndex);
    const column = target.dataset.column;

    if (column) {
      const original =
        node.type === "table" ? node.rows[rowIndex]?.[column] ?? "" : "";
      updateJsonAtPath([...node.path, rowIndex, column], parseEditedValue(original, editedText));
      handled = true;
    }
  }

  if (handled) {
    syncSourceFromJson();
  }
});

documentView.addEventListener("change", (event) => {
  const target = event.target as HTMLInputElement | null;

  if (target?.dataset.editKind !== "boolean" || !state.jsonValue) {
    return;
  }

  const node = getNode(target.dataset.nodeId);

  if (!node) {
    return;
  }

  if (target.dataset.rowIndex && target.dataset.column) {
    updateJsonAtPath(
      [...node.path, Number(target.dataset.rowIndex), target.dataset.column],
      target.checked
    );
  } else {
    updateJsonAtPath(node.path, target.checked);
  }

  syncSourceFromJson();
});

documentView.addEventListener("keydown", (event) => {
  const target = event.target as HTMLElement | null;
  const quickInsertButton = target?.closest<HTMLButtonElement>("[data-quick-insert-template]");

  if (quickInsertButton) {
    return;
  }

  const quickInsertLine = target?.closest<HTMLElement>("[data-quick-insert-line-id]");

  if (quickInsertLine) {
    handleQuickInsertKeydown(event, quickInsertLine);
    return;
  }

  if (!target?.dataset.editKind) {
    return;
  }

  if (event.key === "Enter" && shouldInsertNewline(target, event)) {
    event.preventDefault();
    insertTextAtSelection("\n", target);
    return;
  }

  if (target.dataset.editKind === "list-item" && event.key === "Enter") {
    event.preventDefault();
    insertListItemAfter(target);
  }

  if (
    target.dataset.editKind === "list-item" &&
    (event.key === "Backspace" || event.key === "Delete") &&
    isBlankEditableText(target)
  ) {
    event.preventDefault();
    deleteEmptyListItem(target);
  }

  if (target.dataset.editKind === "heading-key" && event.key === "Enter") {
    event.preventDefault();
    const node = getNode(target.dataset.nodeId);

    if (node?.type === "heading" && isListValue(getValueAtPath(node.path))) {
      target.blur();
      appendListItemFromHeading(node);
      return;
    }

    target.blur();
  }
});

documentView.addEventListener(
  "blur",
  (event) => {
    const target = event.target as HTMLElement | null;

    if (target?.dataset.editKind === "heading-key") {
      commitHeadingRename(target);
    }
  },
  true
);

const recoveredDraft = loadDraft();

if (recoveredDraft !== null) {
  setSourceText(recoveredDraft, true);
  requestAnimationFrame(() => showToast("已恢复上次未保存的草稿", "info"));
} else {
  setSourceText(JSON.stringify(exampleJson, null, 2), false);
}

window.addEventListener("beforeunload", (event) => {
  if (state.dirty) {
    event.preventDefault();
    event.returnValue = "";
  }
});

function query<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);

  if (!element) {
    throw new Error(`Missing element: ${selector}`);
  }

  return element;
}

function enableMenus(): void {
  const menus = Array.from(menuBar.querySelectorAll<HTMLDetailsElement>(".menu"));

  for (const menu of menus) {
    menu.addEventListener("toggle", () => {
      if (!menu.open) {
        return;
      }

      for (const otherMenu of menus) {
        if (otherMenu !== menu) {
          otherMenu.open = false;
        }
      }
    });
  }

  menuBar.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;

    if (target?.closest("button")) {
      closeMenus();
    }
  });

  document.addEventListener("click", (event) => {
    const target = event.target as Node | null;

    if (target && !menuBar.contains(target)) {
      closeMenus();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeMenus();
      closeContextMenu();
      closeConfirmDialog();
    }
  });
}

document.addEventListener("keydown", (event) => {
  const mod = event.ctrlKey || event.metaKey;

  if (!mod) {
    return;
  }

  const key = event.key.toLowerCase();
  const target = event.target as HTMLElement | null;
  const inSourceEditor =
    !!target &&
    (target.closest?.(".cm-editor") !== null || target === jsonInput);

  // Undo/redo inside the source editor is handled by CodeMirror / textarea.
  if ((key === "z" || key === "y") && inSourceEditor) {
    return;
  }

  if (key === "z" || key === "y") {
    event.preventDefault();
    const isRedo = key === "y" || (key === "z" && event.shiftKey);

    if (isRedo) {
      redo();
    } else {
      undo();
    }
    return;
  }

  if (key === "s") {
    event.preventDefault();
    downloadCurrentJson();
    return;
  }

  if (key === "f") {
    event.preventDefault();
    searchInput.focus();
    searchInput.select();
  }
});

function closeMenus(): void {
  for (const menu of menuBar.querySelectorAll<HTMLDetailsElement>(".menu")) {
    menu.open = false;
  }
}

function openNodeContextMenu(nodeIdValue: string | undefined, rect: DOMRect): void {
  const node = getNode(nodeIdValue);

  if (!node) {
    return;
  }

  setSelectedNode(node.id);
  state.contextMenuNodeId = node.id;
  renderContextMenu(node);
  contextMenu.hidden = false;
  const menuRect = contextMenu.getBoundingClientRect();
  const left = clamp(rect.left, 8, window.innerWidth - menuRect.width - 8);
  const top = clamp(rect.bottom + 4, 8, window.innerHeight - menuRect.height - 8);
  contextMenu.style.left = `${left}px`;
  contextMenu.style.top = `${top}px`;
}

function closeContextMenu(): void {
  state.contextMenuNodeId = undefined;
  contextMenu.hidden = true;
  contextMenu.replaceChildren();
  contextMenu.removeAttribute("style");
}

function openPropertyPopover(nodeIdValue: string | undefined, rect: DOMRect): void {
  const node = getNode(nodeIdValue);

  if (!node || !hasPropertyPopover(node)) {
    return;
  }

  closeContextMenu();
  setSelectedNode(node.id);
  state.inspectorClosed = false;
  state.inspectorMinimized = false;
  renderInspector();
  positionInspectorWindow(rect);
}

function positionInspectorWindow(rect: DOMRect): void {
  const margin = 8;
  const statusbarHeight = 30;
  const popoverRect = inspectorWindow.getBoundingClientRect();
  const maxLeft = Math.max(margin, window.innerWidth - popoverRect.width - margin);
  const maxTop = Math.max(margin, window.innerHeight - popoverRect.height - statusbarHeight);
  const left = clamp(rect.left, margin, maxLeft);
  const top = clamp(rect.bottom + 4, margin, maxTop);
  inspectorWindow.style.left = `${left}px`;
  inspectorWindow.style.top = `${top}px`;
  inspectorWindow.style.right = "auto";
}

function renderContextMenu(node: DocNode): void {
  contextMenu.replaceChildren();
  const path = getContextOperationPath(node);
  const canInsertSibling = canInsertSiblingAtPath(path);
  const canInsertChild = isEditableObject(getValueAtPath(path));
  const canConvert = path.length > 0;
  const canDelete = path.length > 0;

  contextMenu.append(
    contextSubmenu("插入对象", [
      contextSubmenu("上方", templateButtons("insert", "before", canInsertSibling)),
      contextSubmenu("下方", templateButtons("insert", "after", canInsertSibling)),
      contextSubmenu("子对象", templateButtons("insert", "child", canInsertChild))
    ]),
    contextSubmenu("转换对象", templateButtons("convert", undefined, canConvert, "转为")),
    contextButton("删除对象", "delete", { disabled: !canDelete, danger: true }),
    contextSubmenu("移动对象", [
      contextButton("上移", "move", { direction: "up", disabled: !canMovePath(path, "up") }),
      contextButton("下移", "move", { direction: "down", disabled: !canMovePath(path, "down") })
    ])
  );
}

function contextSubmenu(label: string, children: HTMLElement[]): HTMLElement {
  const item = element("div", "context-menu-item has-submenu");
  item.append(element("span", "", label));
  const submenu = element("div", "context-submenu");
  submenu.append(...children);
  item.append(submenu);
  return item;
}

function templateButtons(
  action: "insert" | "convert",
  position?: InsertPosition,
  enabled = true,
  labelPrefix = ""
): HTMLElement[] {
  return FIELD_TEMPLATES.map(([template, label]) =>
    contextButton(`${labelPrefix}${label}`, action, {
      template,
      position,
      disabled: !enabled
    })
  );
}

function contextButton(
  label: string,
  action: string,
  options: {
    template?: FieldTemplate;
    position?: InsertPosition;
    direction?: MoveDirection;
    disabled?: boolean;
    danger?: boolean;
  } = {}
): HTMLButtonElement {
  const item = document.createElement("button");
  item.type = "button";
  item.textContent = label;
  item.dataset.contextAction = action;

  if (options.template) {
    item.dataset.template = options.template;
  }

  if (options.position) {
    item.dataset.position = options.position;
  }

  if (options.direction) {
    item.dataset.direction = options.direction;
  }

  item.disabled = Boolean(options.disabled);
  item.classList.toggle("danger-button", Boolean(options.danger));
  return item;
}

function runContextMenuAction(actionButton: HTMLButtonElement): void {
  const node = getNode(state.contextMenuNodeId);

  if (!node) {
    closeContextMenu();
    return;
  }

  const path = getContextOperationPath(node);
  const action = actionButton.dataset.contextAction;
  const template = actionButton.dataset.template as FieldTemplate | undefined;
  const position = actionButton.dataset.position as InsertPosition | undefined;
  const direction = actionButton.dataset.direction as MoveDirection | undefined;

  if (action === "insert" && template && position) {
    insertContextNode(path, template, position);
  }

  if (action === "convert" && template) {
    convertContextNode(path, template);
  }

  if (action === "delete") {
    closeContextMenu();
    openConfirmDialog("删除对象", "确定删除当前对象？此操作可以通过撤销恢复。", () => {
      deleteAtPath(path);
    });
    return;
  }

  if (action === "move" && direction) {
    moveContextNode(path, direction);
  }

  closeContextMenu();
}

function openConfirmDialog(title: string, message: string, onConfirm: () => void): void {
  pendingConfirmAction = onConfirm;
  confirmDialogTitle.textContent = title;
  confirmDialogMessage.textContent = message;
  confirmDialog.hidden = false;
  confirmOkButton.focus();
}

function closeConfirmDialog(): void {
  pendingConfirmAction = undefined;
  confirmDialog.hidden = true;
}

function confirmIfDirty(title: string, message: string, action: () => void): void {
  if (state.dirty) {
    openConfirmDialog(title, message, action);
    return;
  }

  action();
}

type ToastKind = "info" | "error" | "success";
let toastTimer: ReturnType<typeof setTimeout> | undefined;

function showToast(message: string, kind: ToastKind = "info"): void {
  toast.textContent = message;
  toast.className = `toast is-${kind}`;
  toast.hidden = false;

  if (toastTimer) {
    clearTimeout(toastTimer);
  }

  toastTimer = setTimeout(() => {
    toast.hidden = true;
    toastTimer = undefined;
  }, 2500);
}

function getContextOperationPath(node: DocNode): JsonPath {
  return getEditableFieldPath(node);
}

function canInsertSiblingAtPath(path: JsonPath): boolean {
  if (path.length === 0) {
    return false;
  }

  const parent = getValueAtPath(path.slice(0, -1));
  const key = path[path.length - 1];
  return (isPlainObject(parent) && typeof key === "string") || (Array.isArray(parent) && typeof key === "number");
}

function insertContextNode(path: JsonPath, template: FieldTemplate, position: InsertPosition): void {
  const name = defaultNameForTemplate(template);

  if (position === "child") {
    insertChildNode(path, name, template);
    return;
  }

  insertSiblingNode(path, name, template, position);
}

function convertContextNode(path: JsonPath, template: FieldTemplate): void {
  const currentValue = getValueAtPath(path);

  if (typeof currentValue === "undefined" || path.length === 0) {
    return;
  }

  updateJsonAtPath(path, createValueByTemplate(template, currentValue));
  commitJsonMutation();
}

function canMovePath(path: JsonPath, direction: MoveDirection): boolean {
  if (path.length === 0) {
    return false;
  }

  const parent = getValueAtPath(path.slice(0, -1));
  const key = path[path.length - 1];

  if (Array.isArray(parent) && typeof key === "number") {
    return direction === "up" ? key > 0 : key < parent.length - 1;
  }

  if (isPlainObject(parent) && typeof key === "string") {
    const keys = Object.keys(parent);
    const index = keys.indexOf(key);
    return direction === "up" ? index > 0 : index >= 0 && index < keys.length - 1;
  }

  return false;
}

function moveContextNode(path: JsonPath, direction: MoveDirection): void {
  if (!canMovePath(path, direction)) {
    return;
  }

  const parent = getValueAtPath(path.slice(0, -1));
  const key = path[path.length - 1];
  const offset = direction === "up" ? -1 : 1;

  recordSnapshot();

  if (Array.isArray(parent) && typeof key === "number") {
    const nextIndex = key + offset;
    const [item] = parent.splice(key, 1);
    parent.splice(nextIndex, 0, item);
    state.selectedNodeId = nodeId([...path.slice(0, -1), nextIndex], "heading");
    commitJsonMutation();
    return;
  }

  if (isPlainObject(parent) && typeof key === "string") {
    const entries = Object.entries(parent);
    const index = entries.findIndex(([entryKey]) => entryKey === key);
    const nextIndex = index + offset;
    const [entry] = entries.splice(index, 1);
    entries.splice(nextIndex, 0, entry);

    for (const entryKey of Object.keys(parent)) {
      delete parent[entryKey];
    }

    Object.assign(parent, Object.fromEntries(entries));
    state.selectedNodeId = nodeId(path, "heading");
    commitJsonMutation();
  }
}

function defaultNameForTemplate(template: FieldTemplate): string {
  const names: Record<FieldTemplate, string> = {
    text: "新文本",
    list: "新列表",
    table: "新表格",
    object: "新对象",
    image: "新图片",
    file: "新附件",
    html: "新HTML",
    code: "新代码"
  };
  return names[template];
}

function initializeSourceEditor(): void {
  sourceEditor = new EditorView({
    parent: jsonEditorHost,
    state: EditorState.create({
      doc: "",
      extensions: [
        basicSetup,
        json(),
        sharedEditorTheme(),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (!update.docChanged || syncingSourceEditor) {
            return;
          }

          if (state.jsonValue) {
            recordSnapshot();
          }

          scheduleSourceParse(update.state.doc.toString(), true);
        })
      ]
    })
  });
}

function sharedEditorTheme(): Extension {
  return EditorView.theme({
    "&": {
      height: "100%",
      fontSize: "13px"
    },
    ".cm-scroller": {
      fontFamily: '"Cascadia Code", Consolas, "SFMono-Regular", Menlo, monospace',
      lineHeight: "1.5"
    },
    ".cm-content": {
      caretColor: "#185449"
    },
    "&.cm-focused": {
      outline: "none"
    },
    ".cm-gutters": {
      backgroundColor: "#f7f8fa",
      borderRight: "1px solid #d8dde3",
      color: "#7b8790"
    },
    ".cm-activeLine": {
      backgroundColor: "rgba(36, 107, 95, 0.08)"
    },
    ".cm-activeLineGutter": {
      backgroundColor: "rgba(36, 107, 95, 0.1)"
    }
  });
}

function readonlyEditorTheme(): Extension {
  return EditorView.theme({
    "&": {
      height: "auto",
      fontSize: "13px"
    },
    ".cm-scroller": {
      fontFamily: '"Cascadia Code", Consolas, "SFMono-Regular", Menlo, monospace',
      lineHeight: "1.55",
      overflow: "auto"
    },
    ".cm-content": {
      padding: "10px 12px"
    },
    ".cm-gutters": {
      backgroundColor: "#f7f8fa",
      borderRight: "1px solid #d8dde3",
      color: "#7b8790"
    },
    "&.cm-focused": {
      outline: "none"
    }
  });
}

function codeEditorTheme(): Extension {
  return EditorView.theme({
    "&": {
      minHeight: "180px"
    }
  });
}

function syncSourceEditorText(text: string): void {
  if (!sourceEditor || sourceEditor.state.doc.toString() === text) {
    return;
  }

  syncingSourceEditor = true;
  sourceEditor.dispatch({
    changes: {
      from: 0,
      to: sourceEditor.state.doc.length,
      insert: text
    }
  });
  syncingSourceEditor = false;
}

function applySourceLayout(): void {
  workspace.style.setProperty("--source-width", `${state.sourceWidth}px`);
  workspace.classList.toggle("source-collapsed", state.sourceCollapsed);
  sourcePane.classList.toggle("is-collapsed", state.sourceCollapsed);
  sourceCollapsedToggle.checked = state.sourceCollapsed;

  requestAnimationFrame(() => {
    sourceEditor?.requestMeasure();
  });
}

function setMobileView(view: "document" | "source"): void {
  if (view === "source" && state.sourceCollapsed) {
    state.sourceCollapsed = false;
    saveSourceCollapsed();
    applySourceLayout();
  }

  workspace.dataset.mobileView = view;
  showDocumentViewButton.classList.toggle("is-active", view === "document");
  showSourceViewButton.classList.toggle("is-active", view === "source");
}

function enableSourceResize(): void {
  let startX = 0;
  let startWidth = 0;
  let resizing = false;

  sourceResizeHandle.addEventListener("pointerdown", (event) => {
    if (state.sourceCollapsed || window.matchMedia("(max-width: 1080px)").matches) {
      return;
    }

    resizing = true;
    startX = event.clientX;
    startWidth = sourcePane.getBoundingClientRect().width;
    document.body.classList.add("is-resizing-source");
    sourceResizeHandle.setPointerCapture(event.pointerId);
  });

  sourceResizeHandle.addEventListener("pointermove", (event) => {
    if (!resizing) {
      return;
    }

    const viewportMax = Math.max(MIN_SOURCE_WIDTH, window.innerWidth - 620);
    state.sourceWidth = clamp(
      startWidth - (event.clientX - startX),
      MIN_SOURCE_WIDTH,
      Math.min(MAX_SOURCE_WIDTH, viewportMax)
    );
    applySourceLayout();
  });

  sourceResizeHandle.addEventListener("pointerup", (event) => {
    if (!resizing) {
      return;
    }

    resizing = false;
    document.body.classList.remove("is-resizing-source");
    sourceResizeHandle.releasePointerCapture(event.pointerId);
    saveSourceWidth();
  });

  sourceResizeHandle.addEventListener("pointercancel", () => {
    resizing = false;
    document.body.classList.remove("is-resizing-source");
  });
}

function createReadonlyCodeEditor(parent: HTMLElement, content: string, language: string): EditorView {
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: content,
      extensions: [
        minimalSetup,
        ...languageExtensions(language),
        readonlyEditorTheme(),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false)
      ]
    })
  });
  codeEditorViews.push(view);
  return view;
}

function createInspectorCodeEditor(
  parent: HTMLElement,
  content: string,
  language: string,
  onChange: (value: string) => void
): EditorView {
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: content,
      extensions: [
        basicSetup,
        ...languageExtensions(language),
        sharedEditorTheme(),
        codeEditorTheme(),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChange(update.state.doc.toString());
          }
        })
      ]
    })
  });
  inspectorEditorViews.push(view);
  return view;
}

function languageExtensions(language: string): Extension[] {
  const normalized = language.trim().toLowerCase();

  if (normalized === "json") {
    return [json()];
  }

  if (normalized === "ts" || normalized === "typescript") {
    return [javascript({ typescript: true })];
  }

  if (normalized === "tsx") {
    return [javascript({ jsx: true, typescript: true })];
  }

  if (normalized === "js" || normalized === "javascript" || normalized === "jsx") {
    return [javascript({ jsx: normalized === "jsx" })];
  }

  if (normalized === "java") {
    return [javaLanguage()];
  }

  if (normalized === "cpp" || normalized === "c++") {
    return [cppLanguage()];
  }

  if (normalized === "csharp" || normalized === "c#") {
    return [StreamLanguage.define(csharpMode)];
  }

  return [];
}

function destroyCodeEditors(): void {
  while (codeEditorViews.length > 0) {
    codeEditorViews.pop()?.destroy();
  }
}

function destroyInspectorEditors(): void {
  while (inspectorEditorViews.length > 0) {
    inspectorEditorViews.pop()?.destroy();
  }
}

function setSourceText(text: string, dirty: boolean, recordHistory = false): void {
  if (recordHistory) {
    recordSnapshot();
  }

  state.sourceText = text;
  state.dirty = dirty;

  if (jsonInput.value !== text) {
    jsonInput.value = text;
  }
  syncSourceEditorText(text);

  parseAndRender();
}

function scheduleSourceParse(text: string, dirty: boolean): void {
  pendingSourceText = { text, dirty };

  if (sourceParseTimer) {
    clearTimeout(sourceParseTimer);
  }

  sourceParseTimer = setTimeout(() => {
    flushSourceParse();
  }, 300);
}

function flushSourceParse(): void {
  if (sourceParseTimer) {
    clearTimeout(sourceParseTimer);
    sourceParseTimer = undefined;
  }

  if (!pendingSourceText) {
    return;
  }

  const { text, dirty } = pendingSourceText;
  pendingSourceText = undefined;
  setSourceText(text, dirty);
}

function parseAndRender(): void {
  try {
    const parsed = JSON.parse(state.sourceText) as JsonValue;
    state.jsonValue = parsed;
    state.docNodes = buildDocNodes(parsed);
    pruneCollapsedNodeIds();
    state.validationMessages = collectValidationMessages(parsed);
    refreshSearchMatches();
    state.error = "";
    saveDraft();
  } catch (error) {
    state.error = error instanceof Error ? error.message : "JSON 解析失败";
  }

  render();
}

function collectValidationMessages(value: JsonValue): string[] {
  const messages = validateJson(value);
  const duplicates = findDuplicateKeys(state.sourceText);

  for (const issue of duplicates) {
    messages.push(`${issue.path} 存在重复的键 "${issue.key}"。`);
  }

  return messages;
}

function buildDocNodes(value: JsonValue): DocNode[] {
  const nodes: DocNode[] = [];
  visitValue(value, [], 1, undefined, nodes);
  return nodes;
}

function visitValue(
  value: JsonValue,
  path: JsonPath,
  depth: number,
  key: string | undefined,
  nodes: DocNode[]
): void {
  if (isSpecialObjectEntry(key, value)) {
    nodes.push(specialNodeFromEntry(key, value, path, depth));
    return;
  }

  if (key) {
    nodes.push({
      id: nodeId(path, "heading"),
      type: "heading",
      path,
      depth,
      level: Math.min(depth, 10),
      text: key
    });
  }

  if (isPrimitive(value)) {
    nodes.push({
      id: nodeId(path, "paragraph"),
      type: "paragraph",
      path,
      depth,
      value
    });
    return;
  }

  if (Array.isArray(value)) {
    visitArray(value, path, depth, nodes);
    return;
  }

  for (const [childKey, childValue] of Object.entries(value)) {
    visitValue(childValue, [...path, childKey], key ? depth + 1 : depth, childKey, nodes);
  }
}

function visitArray(value: JsonValue[], path: JsonPath, depth: number, nodes: DocNode[]): void {
  if (value.every(isPrimitive)) {
    const items = value.map(formatValue);
    nodes.push({
      id: nodeId(path, "list"),
      type: "list",
      path,
      depth,
      items,
      values: value as JsonPrimitive[]
    });
    return;
  }

  if (value.every(isPlainObject)) {
    const rows = value as JsonObject[];
    nodes.push({
      id: nodeId(path, "table"),
      type: "table",
      path,
      depth,
      columns: collectColumns(rows),
      rows
    });
    return;
  }

  value.forEach((item, index) => {
    visitValue(item, [...path, index], depth + 1, `第 ${index + 1} 项`, nodes);
  });
}

function visitUnknownArray(value: JsonValue[], path: JsonPath, depth: number, nodes: DocNode[]): void {
  nodes.push({
    id: nodeId(path, "unknown"),
    type: "unknown",
    path,
    depth,
    value
  });
}

function collectColumns(rows: JsonObject[]): string[] {
  const columns: string[] = [];

  for (const row of rows) {
    for (const column of Object.keys(row)) {
      if (!columns.includes(column)) {
        columns.push(column);
      }
    }
  }

  return columns;
}

function isSpecialObjectEntry(key: string | undefined, value: JsonValue): value is JsonObject {
  return (
    (key === "::img" || key === "::file" || key === "::html" || key === "::code") &&
    isPlainObject(value)
  );
}

function specialNodeFromEntry(
  key: string | undefined,
  value: JsonObject,
  path: JsonPath,
  depth: number
): ImageNode | FileNode | HtmlNode | CodeNode {
  if (key === "::img") {
    return {
      id: nodeId(path, "image"),
      type: "image",
      path,
      depth,
      data: value
    };
  }

  if (key === "::file") {
    return {
      id: nodeId(path, "file"),
      type: "file",
      path,
      depth,
      data: value
    };
  }

  if (key === "::html") {
    return {
      id: nodeId(path, "html"),
      type: "html",
      path,
      depth,
      data: value
    };
  }

  return {
    id: nodeId(path, "code"),
    type: "code",
    path,
    depth,
    data: value
  };
}

function render(): void {
  closeContextMenu();
  parseError.textContent = state.error;
  nodeCount.textContent = state.searchQuery
    ? `${state.searchMatches.length} 个匹配`
    : `${state.docNodes.length} 个节点`;
  sourceStatus.textContent = state.dirty ? "已修改" : "未修改";
  renderStatusBar();
  undoButton.disabled = state.undoStack.length === 0;
  redoButton.disabled = state.redoStack.length === 0;
  destroyCodeEditors();
  renderOutline();
  documentView.classList.toggle("use-indent", state.useIndent);
  documentView.replaceChildren();

  if (state.error) {
    documentView.prepend(element("p", "doc-error-banner", `源码解析失败：${state.error}（文档显示上一次有效内容）`));
  }

  if (state.docNodes.length === 0) {
    if (!state.error) {
      documentView.append(renderRootQuickInsertLine());
    }
    renderInspector();
    return;
  }

  let hiddenUntilDepth: number | undefined;

  for (const node of state.docNodes) {
    if (typeof hiddenUntilDepth !== "undefined") {
      if (node.type === "heading" && node.depth <= hiddenUntilDepth) {
        hiddenUntilDepth = undefined;
      } else {
        continue;
      }
    }

    documentView.append(renderNodeShell(node));

    if (canQuickInsertAfterNode(node)) {
      documentView.append(renderQuickInsertLine(node));
    }

    if (node.type === "heading" && isEmptyContainer(getValueAtPath(node.path))) {
      documentView.append(renderContainerInsertPanel(node.path, "空容器，插入子对象"));
    }

    if (node.type === "heading" && state.collapsedNodeIds.has(node.id)) {
      hiddenUntilDepth = node.depth;
    }
  }

  renderInspector();
}

function renderNodeShell(node: DocNode): HTMLElement {
  const shell = element("div", "doc-node-shell");
  const nodeElement = renderNode(node);
  const nodeMargin = nodeElement.style.marginLeft;
  nodeElement.style.marginLeft = "";
  shell.style.marginLeft = nodeMargin;
  shell.dataset.shellNodeId = node.id;
  shell.tabIndex = -1;
  shell.classList.toggle("is-active", state.selectedNodeId === node.id);
  attachNodeDrag(shell, node);

  const menuButton = document.createElement("button");
  menuButton.type = "button";
  menuButton.className = "node-menu-button";
  menuButton.dataset.contextMenuId = node.id;
  menuButton.title = "更多操作";
  menuButton.textContent = "⋯";
  shell.append(menuButton);

  if (hasPropertyPopover(node)) {
    const propertyButton = document.createElement("button");
    propertyButton.type = "button";
    propertyButton.className = "node-property-button";
    propertyButton.dataset.propertyId = node.id;
    propertyButton.title = "属性";
    propertyButton.textContent = "⚙";
    shell.append(propertyButton);
  }

  shell.append(nodeElement);
  return shell;
}

function attachNodeDrag(shell: HTMLElement, node: DocNode): void {
  // Root-level nodes have no sibling to reorder against.
  if (node.path.length === 0) {
    return;
  }

  shell.draggable = true;

  shell.addEventListener("dragstart", (event) => {
    const target = event.target as HTMLElement | null;

    // Don't initiate a drag when the user is interacting with editable text
    // fields, buttons, or the quick-insert line inside the shell.
    if (target?.closest('[contenteditable="true"], input, textarea, button, [data-quick-insert-line-id]')) {
      event.preventDefault();
      return;
    }

    state.draggedNodeId = node.id;
    event.dataTransfer?.setData("text/plain", node.id);
    event.dataTransfer && (event.dataTransfer.effectAllowed = "move");
    shell.classList.add("is-dragging");
  });

  shell.addEventListener("dragend", () => {
    shell.classList.remove("is-dragging");
    state.draggedNodeId = undefined;
    clearDragIndicators();
  });

  shell.addEventListener("dragover", (event) => {
    if (!state.draggedNodeId || state.draggedNodeId === node.id) {
      return;
    }

    const draggedNode = getNode(state.draggedNodeId);

    if (!draggedNode || !sharesParent(draggedNode.path, node.path)) {
      return;
    }

    event.preventDefault();
    const rect = shell.getBoundingClientRect();
    const before = event.clientY < rect.top + rect.height / 2;
    showDragIndicator(shell, before);
  });

  shell.addEventListener("drop", (event) => {
    clearDragIndicators();

    if (!state.draggedNodeId || state.draggedNodeId === node.id) {
      return;
    }

    const draggedNode = getNode(state.draggedNodeId);

    if (!draggedNode || !sharesParent(draggedNode.path, node.path)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const rect = shell.getBoundingClientRect();
    const dropBefore = event.clientY < rect.top + rect.height / 2;
    moveNodeRelative(draggedNode, node, dropBefore);
  });
}

function sharesParent(a: JsonPath, b: JsonPath): boolean {
  if (a.length === 0 || b.length === 0) {
    return false;
  }

  if (a.length !== b.length) {
    return false;
  }

  for (let i = 0; i < a.length - 1; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }

  return true;
}

// Moves `source` to sit immediately before/after `target` within the same
// parent, using the existing single-step move so snapshot/validation paths
// are reused.
function moveNodeRelative(source: DocNode, target: DocNode, before: boolean): void {
  const sourcePath = source.path;
  const last = sourcePath[sourcePath.length - 1];

  if (typeof last !== "number" && typeof last !== "string") {
    return;
  }

  // Determine target index in the parent's key order.
  const parent = getValueAtPath(sourcePath.slice(0, -1));
  let order: (string | number)[];

  if (Array.isArray(parent)) {
    order = parent.map((_, idx) => idx);
  } else if (isPlainObject(parent)) {
    order = Object.keys(parent);
  } else {
    return;
  }

  const sourceIndex = order.indexOf(last);

  if (sourceIndex < 0) {
    return;
  }

  const targetLast = target.path[target.path.length - 1];
  let targetIndex = order.indexOf(targetLast);

  if (targetIndex < 0) {
    return;
  }

  // Adjust target index for the removal of the source element.
  if (sourceIndex < targetIndex) {
    targetIndex -= 1;
  }

  const desiredIndex = before ? targetIndex : targetIndex + 1;

  // No-op if the source is already at the desired position.
  if (desiredIndex === sourceIndex) {
    return;
  }

  const steps = desiredIndex - sourceIndex;
  const direction: MoveDirection = steps > 0 ? "down" : "up";

  for (let i = 0; i < Math.abs(steps); i += 1) {
    if (!canMovePath(sourcePath, direction)) {
      break;
    }

    moveContextNode(sourcePath, direction);
  }
}

function showDragIndicator(shell: HTMLElement, before: boolean): void {
  clearDragIndicators();
  shell.classList.add(before ? "is-drop-before" : "is-drop-after");
}

function clearDragIndicators(): void {
  for (const el of documentView.querySelectorAll<HTMLElement>(".is-drop-before, .is-drop-after")) {
    el.classList.remove("is-drop-before", "is-drop-after");
  }
}

function hasPropertyPopover(node: DocNode): boolean {
  return (
    node.type === "image" ||
    node.type === "file" ||
    node.type === "html" ||
    node.type === "code" ||
    node.type === "table"
  );
}

function renderQuickInsertLine(node: DocNode): HTMLElement {
  return renderQuickInsertLineById(node.id, state.useIndent ? `${indentForNode(node)}ch` : "");
}

function renderRootQuickInsertLine(): HTMLElement {
  const wrap = element("div", "doc-empty-root");
  wrap.append(element("p", "doc-empty", "输入\"/\"快速插入内容"));
  wrap.append(renderQuickInsertLineById("root", ""));
  return wrap;
}

function renderQuickInsertLineById(id: string, marginLeft: string): HTMLElement {
  const line = element("div", "quick-insert-line");
  line.dataset.quickInsertLineId = id;
  line.tabIndex = 0;
  line.classList.toggle("is-active", state.quickInsertNodeId === id);
  line.style.marginLeft = marginLeft;

  const command = element("span", "quick-insert-command", state.quickInsertNodeId === id ? state.quickInsertCommand : "");
  const toolbar = element("div", "quick-insert-toolbar");

  for (const [template, label] of FIELD_TEMPLATES) {
    const action = document.createElement("button");
    action.type = "button";
    action.className = `quick-insert-button type-${template}`;
    action.dataset.quickInsertNodeId = id;
    action.dataset.quickInsertTemplate = template;
    action.textContent = templateIcon(template);
    action.title = `插入${label}`;
    toolbar.append(action);
  }

  line.append(command, toolbar);
  return line;
}

function templateIcon(template: FieldTemplate): string {
  const icons: Record<FieldTemplate, string> = {
    text: "TXT",
    list: "LIST",
    table: "TBL",
    object: "OBJ",
    image: "IMG",
    file: "FILE",
    html: "HTML",
    code: "CODE"
  };
  return icons[template];
}

function isCollapsible(node: DocNode): boolean {
  return node.type === "heading";
}

function canQuickInsertAfterNode(node: DocNode): boolean {
  if (node.type === "heading") {
    return false;
  }

  const path = getEditableFieldPath(node);
  return canInsertSiblingAtPath(path) || canInsertIntoPath(path) || canInsertIntoPath([]);
}

function insertQuickObjectAfterNode(nodeIdValue: string | undefined, template: FieldTemplate | undefined): void {
  state.quickInsertCommand = "";

  if (nodeIdValue === "root" && template) {
    insertValueIntoContainer([], defaultNameForTemplate(template), template);
    return;
  }

  const node = getNode(nodeIdValue);

  if (!node || !template) {
    return;
  }

  const path = getEditableFieldPath(node);

  if (canInsertSiblingAtPath(path)) {
    insertSiblingNode(path, defaultNameForTemplate(template), template, "after");
    return;
  }

  if (canInsertIntoPath(path)) {
    insertValueIntoContainer(path, defaultNameForTemplate(template), template);
    return;
  }

  if (canInsertIntoPath([])) {
    insertValueIntoContainer([], defaultNameForTemplate(template), template);
  }
}

function handleQuickInsertKeydown(event: KeyboardEvent, line: HTMLElement): void {
  setQuickInsertLine(line.dataset.quickInsertLineId);

  if (event.key === "Escape") {
    event.preventDefault();
    state.quickInsertCommand = "";
    updateQuickInsertCommandText();
    line.blur();
    return;
  }

  if (event.key === "Enter") {
    event.preventDefault();
    const template = templateFromSlashCommand(state.quickInsertCommand);

    if (template) {
      insertQuickObjectAfterNode(state.quickInsertNodeId, template);
      state.quickInsertCommand = "";
    }
    return;
  }

  if (event.key === "Backspace") {
    event.preventDefault();
    state.quickInsertCommand = state.quickInsertCommand.slice(0, -1);
    updateQuickInsertCommandText();
    return;
  }

  if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();

    if (state.quickInsertCommand || event.key === "/") {
      state.quickInsertCommand += event.key;
      updateQuickInsertCommandText();
    }
  }
}

function updateQuickInsertCommandText(): void {
  const activeLine = documentView.querySelector<HTMLElement>(
    `[data-quick-insert-line-id="${cssEscape(state.quickInsertNodeId || "")}"]`
  );
  activeLine?.classList.toggle("has-command", state.quickInsertCommand.length > 0);
  const command = activeLine?.querySelector<HTMLElement>(".quick-insert-command");

  if (command) {
    command.textContent = state.quickInsertCommand;
  }
}

function templateFromSlashCommand(command: string): FieldTemplate | undefined {
  const normalized = command.trim().toLowerCase();
  const aliases: Record<string, FieldTemplate> = {
    "/txt": "text",
    "/text": "text",
    "/list": "list",
    "/ul": "list",
    "/table": "table",
    "/tbl": "table",
    "/obj": "object",
    "/object": "object",
    "/img": "image",
    "/image": "image",
    "/file": "file",
    "/html": "html",
    "/code": "code"
  };
  return aliases[normalized];
}

function renderNode(node: DocNode): HTMLElement {
  if (node.type === "heading") {
    const tagName = `h${Math.min(node.level, 6)}`;
    const heading = document.createElement(tagName);
    heading.className = `doc-node doc-heading level-${node.level > 10 ? "deep" : node.level}`;
    const collapseButton = document.createElement("button");
    const collapsed = state.collapsedNodeIds.has(node.id);
    collapseButton.type = "button";
    collapseButton.className = "collapse-button";
    collapseButton.dataset.collapseId = node.id;
    collapseButton.textContent = collapsed ? "+" : "-";
    collapseButton.title = collapsed ? "展开" : "收起";
    collapseButton.setAttribute("aria-expanded", collapsed ? "false" : "true");
    const headingText = element("span", "heading-text editable-heading", node.text);
    makeEditable(headingText);
    headingText.dataset.editKind = "heading-key";
    headingText.dataset.nodeId = node.id;
    headingText.dataset.path = JSON.stringify(node.path);
    headingText.dataset.originalText = node.text;
    heading.append(collapseButton);
    heading.append(headingText);
    if (state.showTypeIcons) {
      heading.append(typeIconForHeading(node));
    }
    attachNode(heading, node);
    return heading;
  }

  if (node.type === "paragraph") {
    if (typeof node.value === "boolean") {
      const paragraph = element("p", "doc-node doc-paragraph boolean-field");
      paragraph.append(booleanCheckbox(node.value, node.id));
      attachNode(paragraph, node);
      return paragraph;
    }

    const paragraph = element("p", "doc-node doc-paragraph editable", formatValue(node.value));
    makeEditable(paragraph);
    paragraph.dataset.editKind = "paragraph";
    attachNode(paragraph, node);
    return paragraph;
  }

  if (node.type === "list") {
    const list = document.createElement("ul");
    list.className = "doc-node doc-list";
    attachNode(list, node);

    if (node.items.length === 0) {
      const emptyItem = element("li", "doc-empty-inline", "空数组");
      emptyItem.append(renderContainerInsertPanel(node.path, "插入数组项"));
      list.append(emptyItem);
      return list;
    }

    const ordered = isNumberedList(node.values);

    node.items.forEach((item, index) => {
      const li = document.createElement("li");
      li.className = "doc-list-item";

      const marker = element(
        "span",
        "doc-list-marker",
        ordered ? `${index + 1}.` : "•"
      );
      marker.setAttribute("aria-hidden", "true");

      const displayText = ordered ? stripNumberPrefix(item) : item;
      const text = element("span", "doc-list-text editable", displayText);
      makeEditable(text);
      text.dataset.editKind = "list-item";
      text.dataset.nodeId = node.id;
      text.dataset.index = String(index);

      li.append(marker, text);
      list.append(li);
    });

    return list;
  }

  if (node.type === "table") {
    const wrap = element("div", "doc-node table-wrap");
    attachNode(wrap, node);
    const table = element("table", "doc-table");
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");

    for (const column of node.columns) {
      headRow.append(element("th", "", column));
    }

    thead.append(headRow);
    table.append(thead);

    const tbody = document.createElement("tbody");
    node.rows.forEach((row, rowIndex) => {
      const tr = document.createElement("tr");

      for (const column of node.columns) {
        const value = row[column];
        const cell = document.createElement("td");

        if (typeof value === "boolean") {
          cell.className = "boolean-cell";
          cell.append(booleanCheckbox(value, node.id, rowIndex, column));
        } else if (isPrimitive(value) || typeof value === "undefined") {
          cell.className = "editable";
          cell.textContent = formatValue(value);
          makeEditable(cell);
          cell.dataset.editKind = "table-cell";
          cell.dataset.nodeId = node.id;
          cell.dataset.rowIndex = String(rowIndex);
          cell.dataset.column = column;
        } else {
          cell.className = "nested-cell";
          renderNestedValue(value, [...node.path, rowIndex, column], node.depth + 1, cell);
        }

        tr.append(cell);
      }

      tbody.append(tr);
    });

    table.append(tbody);
    wrap.append(table);
    return wrap;
  }

  if (node.type === "image") {
    return renderImageNode(node);
  }

  if (node.type === "file") {
    return renderFileNode(node);
  }

  if (node.type === "html") {
    return renderHtmlNode(node);
  }

  if (node.type === "code") {
    return renderCodeNode(node);
  }

  const pre = element("pre", "doc-node", JSON.stringify(node.value, null, 2));
  attachNode(pre, node);
  return pre;
}

function renderContainerInsertPanel(path: JsonPath, labelText: string): HTMLElement {
  const panel = element("div", "doc-empty-panel");
  panel.append(element("span", "doc-empty-label", labelText));

  const nameField = inputField("名称", "新对象");
  const typeField = selectField("类型", FIELD_TEMPLATES);
  const addButton = button("插入", () => {
    insertValueIntoContainer(path, nameField.input.value, typeField.select.value as FieldTemplate);
  });

  const target = getValueAtPath(path);
  nameField.wrap.hidden = Array.isArray(target);
  panel.append(nameField.wrap, typeField.wrap, addButton);
  return panel;
}

function insertValueIntoContainer(path: JsonPath, requestedName: string, template: FieldTemplate): void {
  const target = getValueAtPath(path);

  if (isPlainObject(target)) {
    const name = nextAvailableKey(target, requestedName.trim() || defaultNameForTemplate(template));
    recordSnapshot();
    target[name] = createValueByTemplate(template);
    commitJsonMutation();
    setSelectedNode(nodeId([...path, name], "heading"));
    return;
  }

  if (Array.isArray(target)) {
    const insertIndex = target.length;
    recordSnapshot();
    target.push(createValueByTemplate(template));
    commitJsonMutation();
    setSelectedNode(nodeId([...path, insertIndex], "heading"));
  }
}

function canInsertIntoPath(path: JsonPath): boolean {
  const target = getValueAtPath(path);
  return isPlainObject(target) || Array.isArray(target);
}

function isEmptyContainer(value: JsonValue | undefined): boolean {
  return (isPlainObject(value) && Object.keys(value).length === 0) || (Array.isArray(value) && value.length === 0);
}

function booleanCheckbox(
  checked: boolean,
  nodeIdValue: string,
  rowIndex?: number,
  column?: string
): HTMLInputElement {
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = checked;
  checkbox.className = "boolean-checkbox";
  checkbox.dataset.editKind = "boolean";
  checkbox.dataset.nodeId = nodeIdValue;

  if (typeof rowIndex === "number") {
    checkbox.dataset.rowIndex = String(rowIndex);
  }

  if (column) {
    checkbox.dataset.column = column;
  }

  return checkbox;
}

function renderOutline(): void {
  outlineView.replaceChildren();
  const headings = state.docNodes.filter((node): node is HeadingNode => node.type === "heading");
  outlineStatus.textContent = `${headings.length} 项`;

  if (headings.length === 0) {
    outlineView.append(element("p", "outline-empty", state.error ? "源码解析失败" : "暂无标题"));
    return;
  }

  for (const heading of headings) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "outline-item";
    item.dataset.outlineId = heading.id;
    item.style.paddingLeft = `${8 + Math.max(0, heading.depth - 1) * 16}px`;
    item.classList.toggle("is-selected", state.selectedNodeId === heading.id);
    item.classList.toggle("is-collapsed", state.collapsedNodeIds.has(heading.id));
    item.textContent = heading.text;
    outlineView.append(item);
  }
}

function renderStatusBar(): void {
  const node = state.selectedNodeId ? getNode(state.selectedNodeId) : undefined;
  const value = node ? getValueAtPath(node.path) : undefined;
  const typeName = node ? typeNameForValue(value).title : "-";

  statusPath.textContent = `路径: ${node ? pathToString(node.path) : "-"}`;
  statusType.textContent = `类型: ${node ? `${node.type} / ${typeName}` : "-"}`;
  statusNodes.textContent = state.searchQuery
    ? `匹配: ${state.searchMatches.length}`
    : `节点: ${state.docNodes.length}`;
  statusValidation.textContent = `校验: ${state.validationMessages.length}`;
  statusValidation.title = state.validationMessages.join("\n");
  statusValidation.classList.toggle("has-warning", state.validationMessages.length > 0);
  statusSource.textContent = `源码: ${state.dirty ? "已修改" : "未修改"}`;
}

function renderImageNode(node: ImageNode): HTMLElement {
  const block = element("figure", `doc-node image-block align-${getImageAlign(node.data)}`);
  attachNode(block, node);

  const frame = element("div", "image-frame");
  const image = document.createElement("img");
  image.alt = getString(node.data.name) || "图片";
  image.src = dataUrl(node.data, "image");
  applyImageDisplayScale(image, getDisplayScale(node.data));
  frame.append(image);

  const description = getString(node.data.description);
  if (description) {
    frame.append(element("figcaption", "", description));
  }

  block.append(frame);

  block.title = "可粘贴或拖入图片文件替换";
  block.addEventListener("paste", (event) => {
    const file = imageFileFromClipboard(event.clipboardData);

    if (file) {
      event.preventDefault();
      void updateBinaryObject(node.path, file);
    }
  });
  block.addEventListener("dragover", (event) => {
    if (event.dataTransfer?.types.includes("Files")) {
      event.preventDefault();
    }
  });
  block.addEventListener("drop", (event) => {
    const file = imageFileFromDataTransfer(event.dataTransfer);

    if (file) {
      event.preventDefault();
      void updateBinaryObject(node.path, file);
    }
  });

  return block;
}

function imageFileFromClipboard(data: DataTransfer | null): File | undefined {
  if (!data) {
    return undefined;
  }

  for (const item of Array.from(data.items)) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      return item.getAsFile() || undefined;
    }
  }

  return undefined;
}

function imageFileFromDataTransfer(data: DataTransfer | null): File | undefined {
  if (!data) {
    return undefined;
  }

  for (const file of Array.from(data.files)) {
    if (file.type.startsWith("image/")) {
      return file;
    }
  }

  return undefined;
}

function renderFileNode(node: FileNode): HTMLElement {
  const card = element("div", "doc-node file-card");
  attachNode(card, node);

  const ext = getString(node.data.ext).slice(0, 4).toUpperCase() || "FILE";
  card.append(element("span", "file-icon", ext));

  const info = element("div", "");
  info.append(element("h3", "", getString(node.data.name) || "附件"));
  info.append(
    element(
      "p",
      "",
      [getString(node.data.mime), getString(node.data.description)].filter(Boolean).join(" · ")
    )
  );
  card.append(info);

  const link = element("a", "", "下载") as HTMLAnchorElement;
  link.href = dataUrl(node.data, "file");
  link.download = getString(node.data.name) || "attachment";
  card.append(link);

  return card;
}

function renderHtmlNode(node: HtmlNode): HTMLElement {
  const block = element("section", "doc-node html-block");
  attachNode(block, node);

  const content = element("div", "html-content");
  content.innerHTML = sanitizeHtml(getString(node.data.content));
  block.append(content);

  const description = getString(node.data.description);
  if (description) {
    block.append(element("p", "html-description", description));
  }

  return block;
}

function renderCodeNode(node: CodeNode): HTMLElement {
  const block = element("figure", "doc-node code-block");
  attachNode(block, node);

  const language = getCodeLanguage(node.data);
  const captionText = [language, getString(node.data.description)].filter(Boolean).join(" · ");
  if (captionText) {
    block.append(element("figcaption", "", captionText));
  }

  const editorHost = element("div", "code-editor readonly-code-editor");
  block.append(editorHost);
  createReadonlyCodeEditor(editorHost, getString(node.data.content), language);
  return block;
}

function renderNestedValue(value: JsonValue | undefined, path: JsonPath, depth: number, target: HTMLElement): void {
  if (typeof value === "undefined") {
    return;
  }

  if (typeof value === "boolean") {
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = value;
    checkbox.disabled = true;
    checkbox.className = "boolean-checkbox";
    target.append(checkbox);
    return;
  }

  if (isPrimitive(value)) {
    target.append(element("span", "", formatValue(value)));
    return;
  }

  if (isPureImageWrapper(value)) {
    target.append(renderNestedImage(value["::img"] as JsonObject));
    return;
  }

  if (isPureFileWrapper(value)) {
    target.append(renderNestedFile(value["::file"] as JsonObject));
    return;
  }

  if (isPureHtmlWrapper(value)) {
    const block = element("div", "nested-html");
    block.innerHTML = sanitizeHtml(getString((value["::html"] as JsonObject).content));
    target.append(block);
    return;
  }

  if (isPureCodeWrapper(value)) {
    target.append(renderNestedCode(value["::code"] as JsonObject));
    return;
  }

  if (Array.isArray(value)) {
    if (value.every(isPrimitive)) {
      const items = value.map(formatValue);
      const list = document.createElement(items.every((item) => /^\s*\d+[\s.)、-]/.test(item)) ? "ol" : "ul");
      list.className = "nested-list";
      items.forEach((item) => list.append(element("li", "", item)));
      target.append(list);
      return;
    }

    if (value.every(isPlainObject)) {
      target.append(renderNestedTable(value as JsonObject[], path, depth));
      return;
    }

    const list = document.createElement("ul");
    list.className = "nested-list";
    value.forEach((item, index) => {
      const li = document.createElement("li");
      renderNestedValue(item, [...path, index], depth + 1, li);
      list.append(li);
    });
    target.append(list);
    return;
  }

  const objectBlock = element("div", "nested-object");
  for (const [key, childValue] of Object.entries(value)) {
    const row = element("div", "nested-object-row");
    row.append(element("strong", "", key));
    const content = element("div", "nested-object-content");
    renderNestedValue(childValue, [...path, key], depth + 1, content);
    row.append(content);
    objectBlock.append(row);
  }
  target.append(objectBlock);
}

function renderNestedTable(rows: JsonObject[], path: JsonPath, depth: number): HTMLElement {
  const wrap = element("div", "nested-table-wrap");
  const table = element("table", "doc-table nested-table");
  const columns = collectColumns(rows);
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");

  columns.forEach((column) => headRow.append(element("th", "", column)));
  thead.append(headRow);
  table.append(thead);

  const tbody = document.createElement("tbody");
  rows.forEach((row, rowIndex) => {
    const tr = document.createElement("tr");
    columns.forEach((column) => {
      const td = document.createElement("td");
      renderNestedValue(row[column], [...path, rowIndex, column], depth + 1, td);
      tr.append(td);
    });
    tbody.append(tr);
  });
  table.append(tbody);
  wrap.append(table);
  return wrap;
}

function renderNestedImage(data: JsonObject): HTMLElement {
  const block = element("figure", `image-block align-${getImageAlign(data)} nested-special`);
  const frame = element("div", "image-frame");
  const image = document.createElement("img");
  image.alt = getString(data.name) || "图片";
  image.src = dataUrl(data, "image");
  applyImageDisplayScale(image, getDisplayScale(data));
  frame.append(image);
  const description = getString(data.description);
  if (description) {
    frame.append(element("figcaption", "", description));
  }
  block.append(frame);
  return block;
}

function renderNestedFile(data: JsonObject): HTMLElement {
  const card = element("div", "file-card nested-special");
  card.append(element("span", "file-icon", getString(data.ext).slice(0, 4).toUpperCase() || "FILE"));
  const info = element("div", "");
  info.append(element("h3", "", getString(data.name) || "附件"));
  info.append(element("p", "", getString(data.description)));
  card.append(info);
  return card;
}

function renderNestedCode(data: JsonObject): HTMLElement {
  const block = element("figure", "code-block nested-special");
  const captionText = [getCodeLanguage(data), getString(data.description)].filter(Boolean).join(" · ");
  if (captionText) {
    block.append(element("figcaption", "", captionText));
  }
  const editorHost = element("div", "code-editor readonly-code-editor");
  block.append(editorHost);
  createReadonlyCodeEditor(editorHost, getString(data.content), getCodeLanguage(data));
  return block;
}

function typeIconForHeading(node: HeadingNode): HTMLElement {
  const typeName = typeNameForValue(getValueAtPath(node.path));
  const icon = element("span", `type-icon type-${typeName.kind}`, typeName.label);
  icon.title = typeName.title;
  return icon;
}

function typeNameForValue(value: JsonValue | undefined): { kind: string; label: string; title: string } {
  if (isPlainObject(value)) {
    if (isImageWrapper(value)) {
      return { kind: "image", label: "IMG", title: "图片对象" };
    }
    if (isFileWrapper(value)) {
      return { kind: "file", label: "FILE", title: "附件对象" };
    }
    if (isHtmlWrapper(value)) {
      return { kind: "html", label: "HTML", title: "HTML 对象" };
    }
    if (isCodeWrapper(value)) {
      return { kind: "code", label: "CODE", title: "代码对象" };
    }
    return { kind: "object", label: "OBJ", title: "对象" };
  }

  if (Array.isArray(value)) {
    if (value.every(isPlainObject)) {
      return { kind: "table", label: "TBL", title: "对象数组 / 表格" };
    }
    return { kind: "list", label: "LIST", title: "数组 / 列表" };
  }

  if (typeof value === "number") {
    return { kind: "number", label: "NUM", title: "数字" };
  }

  if (typeof value === "boolean") {
    return { kind: "boolean", label: "BOOL", title: "布尔值" };
  }

  if (value === null) {
    return { kind: "null", label: "NULL", title: "空值" };
  }

  return { kind: "text", label: "TXT", title: "文本" };
}

function attachNode(elementNode: HTMLElement, node: DocNode): void {
  elementNode.dataset.nodeId = node.id;
  elementNode.style.marginLeft = state.useIndent ? `${indentForNode(node)}ch` : "";
  elementNode.classList.toggle("is-selected", state.selectedNodeId === node.id);
  elementNode.classList.toggle("is-search-match", state.searchMatches.includes(node.id));
  elementNode.classList.toggle(
    "is-current-match",
    state.searchIndex >= 0 && state.searchMatches[state.searchIndex] === node.id
  );
}

function indentForNode(node: DocNode): number {
  const levelIndent = Math.max(0, node.depth - 1) * INDENT_STEP_CH;
  return node.type === "heading" ? levelIndent : INDENT_BASE_CH + levelIndent;
}

function renderInspector(): void {
  updateInspectorWindowState();
  destroyInspectorEditors();
  inspector.replaceChildren();

  const node = state.selectedNodeId ? getNode(state.selectedNodeId) : undefined;

  if (!node) {
    inspector.className = "inspector-empty";
    inspector.textContent = state.error || "选择文档元素查看属性";
    appendValidationMessages(inspector);
    return;
  }

  inspector.className = "";
  appendValidationMessages(inspector);

  if (node.type === "image") {
    inspector.append(imageScaleField(node));
    inspector.append(imageAlignField(node));
    inspector.append(descriptionField(node.path, "图片说明"));
    inspector.append(filePickerField("替换图片", "image/*", async (file) => {
      await updateBinaryObject(node.path, file);
    }));
  }

  if (node.type === "file") {
    inspector.append(descriptionField(node.path, "附件说明"));
    inspector.append(filePickerField("替换附件", "", async (file) => {
      await updateBinaryObject(node.path, file);
    }));
  }

  if (node.type === "html") {
    inspector.append(htmlContentField(node));
    inspector.append(descriptionField(node.path, "HTML 说明"));
  }

  if (node.type === "code") {
    inspector.append(codeLanguageField(node));
    inspector.append(codeContentField(node));
    inspector.append(descriptionField(node.path, "代码说明"));
  }

  if (node.type === "list") {
    inspector.append(listControls(node));
  }

  if (node.type === "table") {
    inspector.append(tableControls(node));
  }
}

function updateInspectorWindowState(): void {
  inspectorWindow.classList.toggle("is-closed", state.inspectorClosed);
  inspectorWindow.classList.toggle("is-minimized", state.inspectorMinimized);
  minimizeInspectorButton.textContent = state.inspectorMinimized ? "+" : "-";
  minimizeInspectorButton.title = state.inspectorMinimized ? "展开" : "最小化";
}

function enableInspectorDrag(): void {
  let startX = 0;
  let startY = 0;
  let startLeft = 0;
  let startTop = 0;
  let dragging = false;

  inspectorHandle.addEventListener("pointerdown", (event) => {
    const target = event.target as HTMLElement | null;

    if (target?.closest("button") || window.matchMedia("(max-width: 640px)").matches) {
      return;
    }

    const rect = inspectorWindow.getBoundingClientRect();
    dragging = true;
    startX = event.clientX;
    startY = event.clientY;
    startLeft = rect.left;
    startTop = rect.top;
    inspectorHandle.setPointerCapture(event.pointerId);
  });

  inspectorHandle.addEventListener("pointermove", (event) => {
    if (!dragging) {
      return;
    }

    const nextLeft = clamp(startLeft + event.clientX - startX, 12, window.innerWidth - 320);
    const nextTop = clamp(startTop + event.clientY - startY, 76, window.innerHeight - 80);
    inspectorWindow.style.left = `${nextLeft}px`;
    inspectorWindow.style.top = `${nextTop}px`;
    inspectorWindow.style.right = "auto";
  });

  inspectorHandle.addEventListener("pointerup", (event) => {
    dragging = false;
    inspectorHandle.releasePointerCapture(event.pointerId);
  });
}

function objectControls(path: JsonPath): HTMLElement {
  const wrap = element("div", "inspector-group");
  wrap.append(element("h3", "", "对象字段"));

  const nameField = inputField("字段名", "");
  const typeField = selectField("字段类型", [
    ["text", "文本"],
    ["list", "列表"],
    ["table", "表格"],
    ["object", "对象"],
    ["image", "图片"],
    ["file", "附件"],
    ["html", "HTML"],
    ["code", "代码"]
  ]);

  const addButton = button("新增字段", () => {
    const target = getValueAtPath(path);
    const name = nameField.input.value.trim();
    const template = typeField.select.value as FieldTemplate;

    if (!isPlainObject(target) || !name || Object.hasOwn(target, name)) {
      return;
    }

    recordSnapshot();
    target[name] = createValueByTemplate(template);
    commitJsonMutation();
    setSelectedNode(nodeId([...path, name], "heading"));
  });

  wrap.append(nameField.wrap, typeField.wrap, addButton);
  return wrap;
}

function insertSiblingControls(node: HeadingNode): HTMLElement {
  const wrap = element("div", "inspector-group");
  wrap.append(element("h3", "", "插入新对象"));

  const nameField = inputField("新对象名", "新对象");
  const typeField = selectField("对象类型", [
    ["text", "文本"],
    ["list", "列表"],
    ["table", "表格"],
    ["object", "对象"],
    ["image", "图片"],
    ["file", "附件"],
    ["html", "HTML"],
    ["code", "代码"]
  ]);

  const beforeButton = button("左上方插入", () => {
    insertSiblingNode(node.path, nameField.input.value, typeField.select.value as FieldTemplate, "before");
  });
  const afterButton = button("下方插入", () => {
    insertSiblingNode(node.path, nameField.input.value, typeField.select.value as FieldTemplate, "after");
  });
  const childButton = button("插入子级", () => {
    insertChildNode(node.path, nameField.input.value, typeField.select.value as FieldTemplate);
  });
  childButton.disabled = !isEditableObject(getValueAtPath(node.path));

  const actions = element("div", "button-row two-columns");
  actions.append(beforeButton, afterButton, childButton);
  wrap.append(nameField.wrap, typeField.wrap, actions);
  return wrap;
}

function fieldControls(path: JsonPath): HTMLElement {
  const wrap = element("div", "inspector-group");
  wrap.append(element("h3", "", "字段操作"));

  const rename = inputField("字段名", String(path[path.length - 1]));
  const renameButton = button("重命名字段", () => {
    const nextName = rename.input.value.trim();

    if (nextName) {
      renameField(path, nextName);
    }
  });

  const typeField = selectField("转换为", [
    ["text", "文本"],
    ["list", "列表"],
    ["table", "表格"],
    ["object", "对象"],
    ["image", "图片"],
    ["file", "附件"],
    ["html", "HTML"],
    ["code", "代码"]
  ]);

  const convertButton = button("转换类型", () => {
    const currentValue = getValueAtPath(path);
    updateJsonAtPath(
      path,
      createValueByTemplate(typeField.select.value as FieldTemplate, currentValue)
    );
    commitJsonMutation();
  });

  const deleteButton = button("删除字段", () => {
    deleteAtPath(path);
  });
  deleteButton.classList.add("danger-button");

  wrap.append(rename.wrap, renameButton, typeField.wrap, convertButton, deleteButton);
  return wrap;
}

function listControls(node: ListNode): HTMLElement {
  const wrap = element("div", "button-row");
  const addButton = button("新增列表项", () => {
    const list = getValueAtPath(node.path);

    if (Array.isArray(list)) {
      recordSnapshot();
      list.push("");
      commitJsonMutation();
    }
  });
  const deleteButton = button("删除选中项", () => {
    const list = getValueAtPath(node.path);

    if (!Array.isArray(list) || list.length === 0) {
      return;
    }

    const index = state.selectedListIndex ?? list.length - 1;
    recordSnapshot();
    list.splice(clamp(index, 0, list.length - 1), 1);
    state.selectedListIndex = undefined;
    commitJsonMutation();
  });
  deleteButton.classList.add("danger-button");
  wrap.append(addButton, deleteButton);
  return wrap;
}

function tableControls(node: TableNode): HTMLElement {
  const wrap = element("div", "button-row");
  const columnField = inputField("新列名", "");
  const renameField = inputField("重命名选中列为", state.selectedColumn || "");
  const cellTypeField = selectField("选中单元格转为", FIELD_TEMPLATES);
  wrap.append(columnField.wrap);
  const addColumnButton = button("新增表格列", () => {
    const column = columnField.input.value.trim();
    const table = getValueAtPath(node.path);

    if (!column || !Array.isArray(table) || node.columns.includes(column)) {
      return;
    }

    recordSnapshot();
    for (const row of table) {
      if (isPlainObject(row)) {
        row[column] = "";
      }
    }

    commitJsonMutation();
  });
  const addButton = button("新增表格行", () => {
    const table = getValueAtPath(node.path);

    if (Array.isArray(table)) {
      const row: JsonObject = {};

      for (const column of node.columns) {
        row[column] = "";
      }

      recordSnapshot();
      table.push(row);
      commitJsonMutation();
    }
  });
  const renameColumnButton = button("重命名选中列", () => {
    renameTableColumn(node, renameField.input.value.trim());
  });
  const moveRowUpButton = button("行上移", () => {
    moveTableRow(node, "up");
  });
  const moveRowDownButton = button("行下移", () => {
    moveTableRow(node, "down");
  });
  const moveColumnLeftButton = button("列左移", () => {
    moveTableColumn(node, "up");
  });
  const moveColumnRightButton = button("列右移", () => {
    moveTableColumn(node, "down");
  });
  const convertCellButton = button("转换选中单元格", () => {
    convertSelectedTableCell(node, cellTypeField.select.value as FieldTemplate);
  });
  const pasteRowsButton = button("粘贴为表格行", () => {
    void pasteRowsIntoTable(node);
  });
  const pasteColumnButton = button("粘贴到选中列", () => {
    void pasteValuesIntoSelectedColumn(node);
  });
  const deleteColumnButton = button("删除选中列", () => {
    const column = state.selectedColumn;
    const table = getValueAtPath(node.path);

    if (!column || !Array.isArray(table)) {
      return;
    }

    recordSnapshot();
    for (const row of table) {
      if (isPlainObject(row)) {
        delete row[column];
      }
    }

    state.selectedColumn = undefined;
    commitJsonMutation();
  });
  deleteColumnButton.classList.add("danger-button");
  const deleteButton = button("删除选中行", () => {
    const table = getValueAtPath(node.path);

    if (!Array.isArray(table) || table.length === 0) {
      return;
    }

    const index = state.selectedRowIndex ?? table.length - 1;
    recordSnapshot();
    table.splice(clamp(index, 0, table.length - 1), 1);
    state.selectedRowIndex = undefined;
    commitJsonMutation();
  });
  deleteButton.classList.add("danger-button");
  wrap.append(
    addColumnButton,
    addButton,
    renameField.wrap,
    renameColumnButton,
    moveRowUpButton,
    moveRowDownButton,
    moveColumnLeftButton,
    moveColumnRightButton,
    cellTypeField.wrap,
    convertCellButton,
    pasteRowsButton,
    pasteColumnButton,
    deleteColumnButton,
    deleteButton
  );
  return wrap;
}

function renameTableColumn(node: TableNode, nextName: string): void {
  const currentName = state.selectedColumn;
  const table = getValueAtPath(node.path);

  if (!currentName || !nextName || currentName === nextName || !Array.isArray(table) || node.columns.includes(nextName)) {
    return;
  }

  recordSnapshot();
  for (const row of table) {
    if (isPlainObject(row) && Object.hasOwn(row, currentName)) {
      const nextRow: JsonObject = {};
      for (const [key, value] of Object.entries(row)) {
        nextRow[key === currentName ? nextName : key] = value;
      }
      for (const key of Object.keys(row)) {
        delete row[key];
      }
      Object.assign(row, nextRow);
    }
  }
  state.selectedColumn = nextName;
  commitJsonMutation();
}

function moveTableRow(node: TableNode, direction: MoveDirection): void {
  const table = getValueAtPath(node.path);
  const index = state.selectedRowIndex;

  if (!Array.isArray(table) || typeof index !== "number") {
    return;
  }

  const nextIndex = direction === "up" ? index - 1 : index + 1;

  if (nextIndex < 0 || nextIndex >= table.length) {
    return;
  }

  recordSnapshot();
  const [row] = table.splice(index, 1);
  table.splice(nextIndex, 0, row);
  state.selectedRowIndex = nextIndex;
  commitJsonMutation();
}

function moveTableColumn(node: TableNode, direction: MoveDirection): void {
  const column = state.selectedColumn;
  const table = getValueAtPath(node.path);

  if (!column || !Array.isArray(table)) {
    return;
  }

  const columns = collectColumns(table.filter(isPlainObject));
  const index = columns.indexOf(column);
  const nextIndex = direction === "up" ? index - 1 : index + 1;

  if (index < 0 || nextIndex < 0 || nextIndex >= columns.length) {
    return;
  }

  columns.splice(index, 1);
  columns.splice(nextIndex, 0, column);
  recordSnapshot();
  for (const row of table) {
    if (isPlainObject(row)) {
      reorderObjectKeys(row, columns);
    }
  }
  commitJsonMutation();
}

function convertSelectedTableCell(node: TableNode, template: FieldTemplate): void {
  const table = getValueAtPath(node.path);
  const rowIndex = state.selectedRowIndex;
  const column = state.selectedColumn;

  if (!Array.isArray(table) || typeof rowIndex !== "number" || !column || !isPlainObject(table[rowIndex])) {
    return;
  }

  recordSnapshot();
  table[rowIndex][column] = createValueByTemplate(template, table[rowIndex][column]);
  commitJsonMutation();
}

async function pasteRowsIntoTable(node: TableNode): Promise<void> {
  const table = getValueAtPath(node.path);

  if (!Array.isArray(table)) {
    return;
  }

  const rows = parseRowsFromText(await readClipboardTextWithFallback(), node.columns);

  if (rows.length === 0) {
    return;
  }

  const insertIndex = typeof state.selectedRowIndex === "number" ? state.selectedRowIndex + 1 : table.length;
  recordSnapshot();
  table.splice(insertIndex, 0, ...rows);
  commitJsonMutation();
}

async function pasteValuesIntoSelectedColumn(node: TableNode): Promise<void> {
  const table = getValueAtPath(node.path);
  const column = state.selectedColumn;

  if (!Array.isArray(table) || !column) {
    return;
  }

  const values = parseValuesFromText(await readClipboardTextWithFallback());

  if (values.length === 0) {
    return;
  }

  const startIndex = typeof state.selectedRowIndex === "number" ? state.selectedRowIndex : 0;
  recordSnapshot();
  values.forEach((value, offset) => {
    const rowIndex = startIndex + offset;
    while (table.length <= rowIndex) {
      table.push(Object.fromEntries(node.columns.map((item) => [item, ""])));
    }
    const row = table[rowIndex];
    if (isPlainObject(row)) {
      row[column] = value;
    }
  });
  commitJsonMutation();
}

function parseRowsFromText(text: string, fallbackColumns: string[]): JsonObject[] {
  try {
    const value = JSON.parse(text) as JsonValue;
    if (Array.isArray(value)) {
      return value.map((item) => (isPlainObject(item) ? item : { 值: item }));
    }
    if (isPlainObject(value)) {
      return [value];
    }
  } catch {
    // Fall through to TSV parsing.
  }

  const lines = text.split(/\r?\n/).filter((line) => line.length > 0);
  if (lines.length === 0) {
    return [];
  }

  const cells = lines.map((line) => line.split("\t"));
  const columns = fallbackColumns.length > 0 ? fallbackColumns : cells.shift() || [];
  return cells.map((row) =>
    Object.fromEntries(columns.map((column, index) => [column, parseEditedValue("", row[index] ?? "")]))
  );
}

function parseValuesFromText(text: string): JsonValue[] {
  try {
    const value = JSON.parse(text) as JsonValue;
    return Array.isArray(value) ? value : [value];
  } catch {
    return text
      .split(/\r?\n/)
      .filter((line) => line.length > 0)
      .map((line) => parseEditedValue("", line));
  }
}

function reorderObjectKeys(target: JsonObject, orderedKeys: string[]): void {
  const next: JsonObject = {};
  for (const key of orderedKeys) {
    if (Object.hasOwn(target, key)) {
      next[key] = target[key];
    }
  }
  for (const [key, value] of Object.entries(target)) {
    if (!Object.hasOwn(next, key)) {
      next[key] = value;
    }
  }
  for (const key of Object.keys(target)) {
    delete target[key];
  }
  Object.assign(target, next);
}

function button(text: string, onClick: () => void): HTMLButtonElement {
  const item = document.createElement("button");
  item.type = "button";
  item.textContent = text;
  item.addEventListener("click", onClick);
  return item;
}

function inputField(labelText: string, value: string): { wrap: HTMLElement; input: HTMLInputElement } {
  const wrap = element("div", "field");
  const label = element("label", "", labelText);
  const input = document.createElement("input");
  input.type = "text";
  input.value = value;
  wrap.append(label, input);
  return { wrap, input };
}

function selectField(
  labelText: string,
  options: Array<[FieldTemplate, string]>
): { wrap: HTMLElement; select: HTMLSelectElement } {
  const wrap = element("div", "field");
  const label = element("label", "", labelText);
  const select = document.createElement("select");

  for (const [value, text] of options) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    select.append(option);
  }

  wrap.append(label, select);
  return { wrap, select };
}

function createValueByTemplate(template: FieldTemplate, source?: JsonValue): JsonValue {
  if (template === "list") {
    if (Array.isArray(source) && source.every(isPrimitive)) {
      return source;
    }
    if (typeof source !== "undefined") {
      return [sourceToText(source)];
    }
    return [""];
  }

  if (template === "table") {
    if (Array.isArray(source) && source.every(isPlainObject)) {
      return source;
    }
    if (typeof source !== "undefined") {
      return [{ 内容: sourceToText(source) }];
    }
    return [{ 列1: "" }];
  }

  if (template === "object") {
    if (isPlainObject(source)) {
      return source;
    }
    if (typeof source !== "undefined") {
      return { 内容: source };
    }
    return {};
  }

  if (template === "image") {
    return {
      "::img": {
        content: "",
        mime: "image/png",
        ext: "png",
        name: "image.png",
        displayScale: 100,
        align: "center",
        description: sourceToText(source)
      }
    };
  }

  if (template === "file") {
    return {
      "::file": {
        content: "",
        mime: "application/octet-stream",
        ext: "",
        name: "attachment",
        description: sourceToText(source)
      }
    };
  }

  if (template === "html") {
    return {
      "::html": {
        content: sourceToHtml(source),
        description: ""
      }
    };
  }

  if (template === "code") {
    return {
      "::code": {
        language: "ts",
        content: sourceToText(source),
        description: ""
      }
    };
  }

  return typeof source === "undefined" ? "" : sourceToText(source);
}

function sourceToText(source: JsonValue | undefined): string {
  if (typeof source === "undefined") {
    return "";
  }

  if (isPrimitive(source)) {
    return formatValue(source);
  }

  return JSON.stringify(source, null, 2);
}

function sourceToHtml(source: JsonValue | undefined): string {
  const text = sourceToText(source);
  return text ? `<p>${escapeHtmlText(text)}</p>` : "<p>HTML 内容</p>";
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function imageScaleField(node: ImageNode): HTMLElement {
  const wrap = element("div", "field");
  const label = element("label", "", "显示尺寸百分比");
  const input = document.createElement("input");
  input.type = "number";
  input.min = "1";
  input.max = "200";
  input.step = "1";
  input.value = String(getDisplayScale(node.data));
  input.addEventListener("input", () => {
    const next = clamp(Number(input.value) || 100, 1, 200);
    updateJsonAtPath([...node.path, "displayScale"], next);
    commitJsonMutation();
  });
  wrap.append(label, input);
  return wrap;
}

function imageAlignField(node: ImageNode): HTMLElement {
  const wrap = element("div", "field");
  const label = element("label", "", "对齐方式");
  const select = document.createElement("select");

  for (const [value, text] of [
    ["left", "左对齐"],
    ["center", "居中"],
    ["right", "右对齐"]
  ] as Array<[AlignMode, string]>) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    option.selected = getImageAlign(node.data) === value;
    select.append(option);
  }

  select.addEventListener("change", () => {
    updateJsonAtPath([...node.path, "align"], select.value as AlignMode);
    commitJsonMutation();
  });

  wrap.append(label, select);
  return wrap;
}

function htmlContentField(node: HtmlNode): HTMLElement {
  const wrap = element("div", "field");
  const label = element("label", "", "HTML 内容");
  const editorHost = element("div", "inspector-code-editor");
  createInspectorCodeEditor(
    editorHost,
    getString(node.data.content),
    "html",
    (value) => {
      updateJsonAtPath([...node.path, "content"], value);
      syncSourceFromJson();
    }
  );
  editorHost.addEventListener("focusout", (event) => {
    const nextTarget = event.relatedTarget as Node | null;

    if (nextTarget && editorHost.contains(nextTarget)) {
      return;
    }

    commitJsonMutation();
  });
  wrap.append(label, editorHost);
  return wrap;
}

function codeLanguageField(node: CodeNode): HTMLElement {
  const wrap = element("div", "field");
  const label = element("label", "", "代码语言");
  const select = document.createElement("select");
  const current = getCodeLanguage(node.data);
  const languages = ["text", "json", "html", "css", "js", "ts", "jsx", "tsx", "c#", "c++", "java"];

  for (const language of languages.includes(current) ? languages : [...languages, current]) {
    const option = document.createElement("option");
    option.value = language;
    option.textContent = language;
    option.selected = current === language;
    select.append(option);
  }

  select.addEventListener("change", () => {
    updateJsonAtPath([...node.path, "language"], select.value);
    commitJsonMutation();
  });
  wrap.append(label, select);
  return wrap;
}

function codeContentField(node: CodeNode): HTMLElement {
  const wrap = element("div", "field");
  const label = element("label", "", "代码内容");
  const editorHost = element("div", "inspector-code-editor");
  createInspectorCodeEditor(
    editorHost,
    getString(node.data.content),
    getCodeLanguage(node.data),
    (value) => {
      updateJsonAtPath([...node.path, "content"], value);
      syncSourceFromJson();
    }
  );
  editorHost.addEventListener("focusout", (event) => {
    const nextTarget = event.relatedTarget as Node | null;

    if (nextTarget && editorHost.contains(nextTarget)) {
      return;
    }

    commitJsonMutation();
  });
  wrap.append(label, editorHost);
  return wrap;
}

function descriptionField(path: JsonPath, labelText: string): HTMLElement {
  const wrap = element("div", "field");
  const label = element("label", "", labelText);
  const input = document.createElement("input");
  input.type = "text";
  input.value = getString(getValueAtPath([...path, "description"]));
  input.addEventListener("change", () => {
    updateJsonAtPath([...path, "description"], input.value);
    commitJsonMutation();
  });
  wrap.append(label, input);
  return wrap;
}

function filePickerField(
  labelText: string,
  accept: string,
  onFile: (file: File) => Promise<void>
): HTMLElement {
  const wrap = element("div", "field");
  const label = element("label", "", labelText);
  const input = document.createElement("input");
  input.type = "file";
  input.accept = accept;
  input.addEventListener("change", async () => {
    const file = input.files?.[0];

    if (!file) {
      return;
    }

    await onFile(file);
    input.value = "";
  });
  wrap.append(label, input);
  return wrap;
}

async function updateBinaryObject(path: JsonPath, file: File): Promise<void> {
  const target = getValueAtPath(path);

  if (!isPlainObject(target)) {
    return;
  }

  recordSnapshot();
  target.content = await readFileAsBase64(file);
  target.mime = file.type || "application/octet-stream";
  target.ext = file.name.includes(".") ? file.name.split(".").pop() || "" : "";
  target.name = file.name;
  commitJsonMutation();
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      const result = String(reader.result || "");
      resolve(result.includes(",") ? result.split(",").pop() || "" : result);
    });
    reader.addEventListener("error", () => reject(reader.error));
    reader.readAsDataURL(file);
  });
}

function fieldCode(labelText: string, value: string): HTMLElement {
  const wrap = element("div", "field");
  wrap.append(element("label", "", labelText), element("code", "", value));
  return wrap;
}

function appendValidationMessages(target: HTMLElement): void {
  if (state.validationMessages.length === 0) {
    return;
  }

  const wrap = element("div", "validation-list");
  wrap.append(element("h3", "", "结构提示"));

  for (const message of state.validationMessages) {
    wrap.append(element("p", "", message));
  }

  target.append(wrap);
}

function getValueAtPath(path: JsonPath): JsonValue | undefined {
  if (!state.jsonValue) {
    return undefined;
  }

  let cursor: JsonValue = state.jsonValue;

  for (const segment of path) {
    if (Array.isArray(cursor) && typeof segment === "number") {
      cursor = cursor[segment] as JsonValue;
      continue;
    }

    if (isPlainObject(cursor) && typeof segment === "string") {
      cursor = cursor[segment] as JsonValue;
      continue;
    }

    return undefined;
  }

  return cursor;
}

function deleteAtPath(path: JsonPath): void {
  if (path.length === 0) {
    return;
  }

  const parent = getValueAtPath(path.slice(0, -1));
  const key = path[path.length - 1];

  if (Array.isArray(parent) && typeof key === "number") {
    recordSnapshot();
    parent.splice(key, 1);
    const fallbackIndex = Math.min(key, parent.length - 1);
    const fallbackPath = fallbackIndex >= 0 ? [...path.slice(0, -1), fallbackIndex] : undefined;
    state.selectedNodeId = fallbackPath ? nodeId(fallbackPath, "heading") : undefined;
    commitJsonMutation();
    focusNodeShell(state.selectedNodeId);
  }

  if (isPlainObject(parent) && typeof key === "string") {
    recordSnapshot();
    delete parent[key];
    const remainingKeys = Object.keys(parent);
    const fallbackKey = remainingKeys[remainingKeys.length - 1];
    const fallbackPath = fallbackKey ? [...path.slice(0, -1), fallbackKey] : undefined;
    state.selectedNodeId = fallbackPath ? nodeId(fallbackPath, "heading") : undefined;
    commitJsonMutation();
    focusNodeShell(state.selectedNodeId);
  }
}

function renameField(path: JsonPath, nextName: string): JsonPath | undefined {
  if (path.length === 0) {
    return;
  }

  const parent = getValueAtPath(path.slice(0, -1));
  const key = path[path.length - 1];

  if (!isPlainObject(parent) || typeof key !== "string" || key === nextName) {
    return undefined;
  }

  if (Object.hasOwn(parent, nextName)) {
    return undefined;
  }

  const nextParent: JsonObject = {};
  for (const [parentKey, value] of Object.entries(parent)) {
    nextParent[parentKey === key ? nextName : parentKey] = value;
  }

  recordSnapshot();
  for (const parentKey of Object.keys(parent)) {
    delete parent[parentKey];
  }
  Object.assign(parent, nextParent);
  const nextPath = [...path.slice(0, -1), nextName];
  state.selectedNodeId = nodeId(nextPath, "heading");
  commitJsonMutation();
  return nextPath;
}

function insertSiblingNode(
  path: JsonPath,
  requestedName: string,
  template: FieldTemplate,
  position: "before" | "after"
): void {
  if (path.length === 0) {
    return;
  }

  const parent = getValueAtPath(path.slice(0, -1));
  const currentKey = path[path.length - 1];

  if (Array.isArray(parent) && typeof currentKey === "number") {
    const insertIndex = position === "before" ? currentKey : currentKey + 1;
    recordSnapshot();
    parent.splice(insertIndex, 0, createValueByTemplate(template));
    commitJsonMutation();
    setSelectedNode(nodeId([...path.slice(0, -1), insertIndex], "heading"));
    return;
  }

  if (!isPlainObject(parent) || typeof currentKey !== "string") {
    return;
  }

  const name = nextAvailableKey(parent, requestedName.trim() || "新对象");
  const nextParent: JsonObject = {};

  for (const [key, value] of Object.entries(parent)) {
    if (key === currentKey && position === "before") {
      nextParent[name] = createValueByTemplate(template);
    }

    nextParent[key] = value;

    if (key === currentKey && position === "after") {
      nextParent[name] = createValueByTemplate(template);
    }
  }

  recordSnapshot();

  for (const key of Object.keys(parent)) {
    delete parent[key];
  }

  Object.assign(parent, nextParent);
  commitJsonMutation();
  setSelectedNode(nodeId([...path.slice(0, -1), name], "heading"));
}

async function pasteJsonBelowActiveNode(): Promise<void> {
  if (!state.jsonValue) {
    showToast("当前文档不是有效 JSON，无法粘贴", "error");
    return;
  }

  const node = state.selectedNodeId ? getNode(state.selectedNodeId) : undefined;

  if (!node) {
    showToast("请先选中一个对象", "error");
    return;
  }

  const clipboardText = await readClipboardTextWithFallback();

  let pastedValue: JsonValue;

  try {
    pastedValue = JSON.parse(clipboardText) as JsonValue;
  } catch {
    showToast("剪贴板内容不是有效 JSON", "error");
    return;
  }

  if (!insertJsonValueBelowPath(getEditableFieldPath(node), pastedValue)) {
    showToast("当前位置无法在下方粘贴对象", "error");
  }
}

async function readClipboardTextWithFallback(): Promise<string> {
  try {
    return await navigator.clipboard.readText();
  } catch {
    return window.prompt("无法直接读取剪贴板，请在这里粘贴 JSON 内容。", "") || "";
  }
}

function insertJsonValueBelowPath(path: JsonPath, value: JsonValue): boolean {
  if (!state.jsonValue) {
    return false;
  }

  if (path.length === 0) {
    return insertJsonValueIntoRoot(value);
  }

  const parent = getValueAtPath(path.slice(0, -1));
  const currentKey = path[path.length - 1];

  if (Array.isArray(parent) && typeof currentKey === "number") {
    const insertIndex = currentKey + 1;
    recordSnapshot();
    parent.splice(insertIndex, 0, value);
    commitJsonMutation();
    setSelectedNode(nodeId([...path.slice(0, -1), insertIndex], "heading"));
    return true;
  }

  if (!isPlainObject(parent) || typeof currentKey !== "string") {
    return false;
  }

  const name = nextAvailableKey(parent, "粘贴对象");
  const nextParent: JsonObject = {};

  for (const [key, existingValue] of Object.entries(parent)) {
    nextParent[key] = existingValue;

    if (key === currentKey) {
      nextParent[name] = value;
    }
  }

  if (!Object.hasOwn(parent, currentKey)) {
    return false;
  }

  recordSnapshot();

  for (const key of Object.keys(parent)) {
    delete parent[key];
  }

  Object.assign(parent, nextParent);
  commitJsonMutation();
  setSelectedNode(nodeId([...path.slice(0, -1), name], "heading"));
  return true;
}

function insertJsonValueIntoRoot(value: JsonValue): boolean {
  if (isPlainObject(state.jsonValue)) {
    const name = nextAvailableKey(state.jsonValue, "粘贴对象");
    recordSnapshot();
    state.jsonValue[name] = value;
    commitJsonMutation();
    setSelectedNode(nodeId([name], "heading"));
    return true;
  }

  if (Array.isArray(state.jsonValue)) {
    const insertIndex = state.jsonValue.length;
    recordSnapshot();
    state.jsonValue.push(value);
    commitJsonMutation();
    setSelectedNode(nodeId([insertIndex], "heading"));
    return true;
  }

  return false;
}

function insertChildNode(path: JsonPath, requestedName: string, template: FieldTemplate): void {
  const target = getValueAtPath(path);

  if (!isEditableObject(target)) {
    return;
  }

  const name = nextAvailableKey(target, requestedName.trim() || "新对象");
  recordSnapshot();
  target[name] = createValueByTemplate(template);
  commitJsonMutation();
  setSelectedNode(nodeId([...path, name], "heading"));
}

function nextAvailableKey(target: JsonObject, baseName: string): string {
  if (!Object.hasOwn(target, baseName)) {
    return baseName;
  }

  let index = 2;
  while (Object.hasOwn(target, `${baseName} ${index}`)) {
    index += 1;
  }

  return `${baseName} ${index}`;
}

function updateJsonAtPath(path: JsonPath, value: JsonValue): void {
  if (!state.jsonValue || path.length === 0) {
    return;
  }

  let cursor: JsonValue = state.jsonValue;

  for (let index = 0; index < path.length - 1; index += 1) {
    const segment = path[index];

    if (Array.isArray(cursor) && typeof segment === "number") {
      cursor = cursor[segment] as JsonValue;
      continue;
    }

    if (isPlainObject(cursor) && typeof segment === "string") {
      cursor = cursor[segment] as JsonValue;
      continue;
    }

    return;
  }

  const last = path[path.length - 1];

  if (Array.isArray(cursor) && typeof last === "number") {
    recordSnapshot();
    cursor[last] = value;
  }

  if (isPlainObject(cursor) && typeof last === "string") {
    recordSnapshot();
    cursor[last] = value;
  }
}

function insertListItemAfter(target: HTMLElement): void {
  const node = getNode(target.dataset.nodeId);

  if (!node || node.type !== "list") {
    return;
  }

  const list = getValueAtPath(node.path);
  const index = Number(target.dataset.index);

  if (!Array.isArray(list) || !Number.isFinite(index)) {
    return;
  }

  const currentText = readEditableText(target);
  const original = node.values[index] ?? "";
  recordSnapshot();
  const orderedBeforeInsert = isNumberedList(list);
  const storedCurrent = orderedBeforeInsert ? applyOrderedPrefix(index, currentText) : currentText;
  list[index] = parseEditedValue(original, storedCurrent);
  const shouldRenumber = isNumberedList(list);
  list.splice(index + 1, 0, shouldRenumber ? `${index + 2}. ` : "");
  if (shouldRenumber) {
    renumberList(list);
  }
  commitJsonMutation();

  requestAnimationFrame(() => {
    const next = documentView.querySelector<HTMLElement>(
      `[data-node-id="${cssEscape(node.id)}"][data-index="${index + 1}"]`
    );
    focusEditableAtEnd(next);
  });
}

function deleteEmptyListItem(target: HTMLElement): void {
  const node = getNode(target.dataset.nodeId);

  if (!node || node.type !== "list") {
    return;
  }

  const list = getValueAtPath(node.path);
  const index = Number(target.dataset.index);

  if (!Array.isArray(list) || !Number.isFinite(index)) {
    return;
  }

  recordSnapshot();
  list.splice(index, 1);
  commitJsonMutation();

  requestAnimationFrame(() => {
    const nextIndex = Math.max(0, Math.min(index, list.length - 1));
    const next = documentView.querySelector<HTMLElement>(
      `[data-node-id="${cssEscape(node.id)}"][data-index="${nextIndex}"]`
    );
    focusEditableAtEnd(next);
  });
}

function appendListItemFromHeading(node: HeadingNode): void {
  const list = getValueAtPath(node.path);

  if (!isListValue(list)) {
    return;
  }

  recordSnapshot();
  const shouldRenumber = isNumberedList(list);
  list.push(shouldRenumber ? `${list.length + 1}. ` : "");
  if (shouldRenumber) {
    renumberList(list);
  }
  commitJsonMutation();

  requestAnimationFrame(() => {
    const listNode = state.docNodes.find(
      (item): item is ListNode => item.type === "list" && pathsEqual(item.path, node.path)
    );
    const next = listNode
      ? documentView.querySelector<HTMLElement>(
          `[data-node-id="${cssEscape(listNode.id)}"][data-index="${list.length - 1}"]`
        )
      : undefined;
    focusEditableAtEnd(next);
  });
}

function isListValue(value: JsonValue | undefined): value is JsonValue[] {
  return Array.isArray(value) && value.every(isPrimitive);
}

function pathsEqual(left: JsonPath, right: JsonPath): boolean {
  return left.length === right.length && left.every((segment, index) => segment === right[index]);
}

function isBlankEditableText(target: HTMLElement): boolean {
  return readEditableText(target).replace(/\n/g, "").trim() === "";
}

function focusEditableAtEnd(target: HTMLElement | null | undefined): void {
  if (!target) {
    return;
  }

  target.focus();
  const range = document.createRange();
  range.selectNodeContents(target);
  range.collapse(false);

  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function renumberList(list: JsonValue[]): void {
  list.forEach((item, index) => {
    const text = formatValue(item);
    list[index] = `${index + 1}. ${stripNumberPrefix(text)}`;
  });
}

function isNumberedList(list: JsonValue[]): boolean {
  return list.length > 0 && list.every((item) => isPrimitive(item) && numberPrefixPattern().test(formatValue(item)));
}

function stripNumberPrefix(text: string): string {
  return text.replace(numberPrefixPattern(), "");
}

// Re-applies the "N. " prefix to an ordered list item that was edited without
// its marker (the marker is rendered separately, so the editable text never
// contains the number).
function applyOrderedPrefix(index: number, text: string): string {
  return `${index + 1}. ${text}`;
}

function numberPrefixPattern(): RegExp {
  return /^\s*\d+[\s.)、-]*/;
}

function insertTextAtSelection(text: string, target?: HTMLElement): void {
  const selection = window.getSelection();

  if (!selection || selection.rangeCount === 0) {
    return;
  }

  selection.deleteFromDocument();
  selection.getRangeAt(0).insertNode(document.createTextNode(text));
  selection.collapseToEnd();

  target?.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
}

function shouldInsertNewline(target: HTMLElement, event: KeyboardEvent): boolean {
  const kind = target.dataset.editKind || "";

  if (kind === "paragraph" || kind === "table-cell") {
    return !event.ctrlKey && !event.metaKey;
  }

  if (kind === "list-item") {
    return event.altKey || event.shiftKey;
  }

  return false;
}

function commitHeadingRename(target: HTMLElement): void {
  const pathText = target.dataset.path;
  const originalText = target.dataset.originalText || "";
  const nextName = readEditableText(target).trim();

  if (!pathText || !nextName || nextName === originalText) {
    target.textContent = originalText;
    return;
  }

  const path = JSON.parse(pathText) as JsonPath;
  const topBefore = target.getBoundingClientRect().top;
  const scrollBefore = documentView.scrollTop;
  const nextPath = renameField(path, nextName);

  if (nextPath) {
    requestAnimationFrame(() => {
      const nextNodeId = nodeId(nextPath, "heading");
      const nextHeading = documentView.querySelector<HTMLElement>(
        `[data-node-id="${cssEscape(nextNodeId)}"]`
      );

      if (!nextHeading) {
        return;
      }

      documentView.scrollTop += nextHeading.getBoundingClientRect().top - topBefore;
      if (documentView.scrollTop === scrollBefore) {
        nextHeading.scrollIntoView({ block: "nearest" });
      }
    });
  }
}

function syncSourceFromJson(): void {
  if (!state.jsonValue) {
    return;
  }

  state.dirty = true;
  state.sourceText = JSON.stringify(state.jsonValue, null, 2);
  jsonInput.value = state.sourceText;
  syncSourceEditorText(state.sourceText);
  sourceStatus.textContent = "已修改";
  renderStatusBar();
}

function commitJsonMutation(): void {
  syncSourceFromJson();
  state.docNodes = state.jsonValue ? buildDocNodes(state.jsonValue) : [];
  state.validationMessages = state.jsonValue ? validateJson(state.jsonValue) : [];
  refreshSearchMatches();
  saveDraft();
  render();
}

function recordSnapshot(): void {
  if (!state.jsonValue) {
    return;
  }

  const snapshot = JSON.stringify(state.jsonValue);
  if (state.undoStack[state.undoStack.length - 1] !== snapshot) {
    state.undoStack.push(snapshot);
  }

  if (state.undoStack.length > 100) {
    state.undoStack.shift();
  }

  state.redoStack = [];
}

function undo(): void {
  if (state.undoStack.length === 0) {
    return;
  }

  if (state.jsonValue) {
    state.redoStack.push(JSON.stringify(state.jsonValue));
  }
  const snapshot = state.undoStack.pop();

  if (snapshot) {
    restoreSnapshot(snapshot);
  }
}

function redo(): void {
  if (!state.jsonValue || state.redoStack.length === 0) {
    return;
  }

  state.undoStack.push(JSON.stringify(state.jsonValue));
  const snapshot = state.redoStack.pop();

  if (snapshot) {
    restoreSnapshot(snapshot);
  }
}

function restoreSnapshot(snapshot: string): void {
  state.sourceText = JSON.stringify(JSON.parse(snapshot), null, 2);
  state.dirty = true;
  jsonInput.value = state.sourceText;
  syncSourceEditorText(state.sourceText);
  parseAndRender();
}

function setSelectedNode(
  id: string | undefined,
  listIndex?: number,
  rowIndex?: number,
  column?: string
): void {
  state.selectedNodeId = id;
  state.selectedListIndex = listIndex;
  state.selectedRowIndex = rowIndex;
  state.selectedColumn = column;

  for (const elementNode of documentView.querySelectorAll<HTMLElement>("[data-node-id]")) {
    elementNode.classList.toggle("is-selected", elementNode.dataset.nodeId === id);
  }

  for (const shell of documentView.querySelectorAll<HTMLElement>("[data-shell-node-id]")) {
    shell.classList.toggle("is-active", shell.dataset.shellNodeId === id);
  }

  for (const item of outlineView.querySelectorAll<HTMLElement>("[data-outline-id]")) {
    item.classList.toggle("is-selected", item.dataset.outlineId === id);
  }

  renderStatusBar();
  renderInspector();
}

function focusNodeShell(id: string | undefined): void {
  if (!id) {
    return;
  }

  requestAnimationFrame(() => {
    const shell = documentView.querySelector<HTMLElement>(`[data-shell-node-id="${cssEscape(id)}"]`);
    shell?.focus({ preventScroll: false });
  });
}

function setQuickInsertLine(id: string | undefined): void {
  if (state.quickInsertNodeId !== id) {
    state.quickInsertCommand = "";
  }

  state.quickInsertNodeId = id;

  for (const line of documentView.querySelectorAll<HTMLElement>("[data-quick-insert-line-id]")) {
    line.classList.toggle("is-active", line.dataset.quickInsertLineId === id);
    line.classList.toggle(
      "has-command",
      line.dataset.quickInsertLineId === id && state.quickInsertCommand.length > 0
    );
    const command = line.querySelector<HTMLElement>(".quick-insert-command");
    if (command) {
      command.textContent = line.dataset.quickInsertLineId === id ? state.quickInsertCommand : "";
    }
  }
}

function scrollNodeIntoView(id: string): void {
  documentView
    .querySelector<HTMLElement>(`[data-node-id="${cssEscape(id)}"]`)
    ?.scrollIntoView({ block: "center", behavior: "smooth" });
}

function toggleCollapse(id: string | undefined): void {
  if (!id) {
    return;
  }

  if (state.collapsedNodeIds.has(id)) {
    state.collapsedNodeIds.delete(id);
  } else {
    state.collapsedNodeIds.add(id);
  }

  saveCollapsedNodeIds();
  render();
}

function refreshSearchMatches(): void {
  const queryText = state.searchQuery.toLowerCase();

  if (!queryText) {
    state.searchMatches = [];
    state.searchIndex = -1;
    return;
  }

  state.searchMatches = state.docNodes
    .filter((node) => searchableText(node).toLowerCase().includes(queryText))
    .map((node) => node.id);

  if (state.searchMatches.length === 0) {
    state.searchIndex = -1;
    return;
  }

  if (state.searchIndex < 0 || state.searchIndex >= state.searchMatches.length) {
    state.searchIndex = 0;
  }
}

function goToSearchMatch(direction: -1 | 1): void {
  if (state.searchMatches.length === 0) {
    return;
  }

  state.searchIndex =
    (state.searchIndex + direction + state.searchMatches.length) % state.searchMatches.length;
  const nodeIdValue = state.searchMatches[state.searchIndex];
  revealNode(getNode(nodeIdValue));
  setSelectedNode(nodeIdValue);
  render();
  documentView
    .querySelector<HTMLElement>(`[data-node-id="${cssEscape(nodeIdValue)}"]`)
    ?.scrollIntoView({ block: "center", behavior: "smooth" });
}

function revealNode(node: DocNode | undefined): void {
  if (!node) {
    return;
  }

  state.collapsedNodeIds.delete(node.id);

  for (let index = 1; index <= node.path.length; index += 1) {
    state.collapsedNodeIds.delete(nodeId(node.path.slice(0, index), "heading"));
  }

  saveCollapsedNodeIds();
}

function loadCollapsedNodeIds(): Set<string> {
  try {
    const raw = localStorage.getItem(COLLAPSE_STORAGE_KEY);
    const value = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(value) ? value.filter((item) => typeof item === "string") : []);
  } catch {
    return new Set();
  }
}

function saveCollapsedNodeIds(): void {
  try {
    localStorage.setItem(COLLAPSE_STORAGE_KEY, JSON.stringify([...state.collapsedNodeIds]));
  } catch {
    // Ignore storage failures; folding should still work in-memory.
  }
}

function loadShowTypeIcons(): boolean {
  try {
    return localStorage.getItem(SHOW_TYPE_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

function saveShowTypeIcons(): void {
  try {
    localStorage.setItem(SHOW_TYPE_STORAGE_KEY, String(state.showTypeIcons));
  } catch {
    // Ignore storage failures; the toggle should still work in-memory.
  }
}

function loadUseIndent(): boolean {
  try {
    return localStorage.getItem(INDENT_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function saveUseIndent(): void {
  try {
    localStorage.setItem(INDENT_STORAGE_KEY, String(state.useIndent));
  } catch {
    // Ignore storage failures; the toggle should still work in-memory.
  }
}

function loadSourceWidth(): number {
  try {
    const value = Number(localStorage.getItem(SOURCE_WIDTH_STORAGE_KEY));
    return clamp(Number.isFinite(value) ? value : DEFAULT_SOURCE_WIDTH, MIN_SOURCE_WIDTH, MAX_SOURCE_WIDTH);
  } catch {
    return DEFAULT_SOURCE_WIDTH;
  }
}

function saveSourceWidth(): void {
  try {
    localStorage.setItem(SOURCE_WIDTH_STORAGE_KEY, String(state.sourceWidth));
  } catch {
    // Ignore storage failures; the width should still work in-memory.
  }
}

function loadSourceCollapsed(): boolean {
  try {
    return localStorage.getItem(SOURCE_COLLAPSED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function saveSourceCollapsed(): void {
  try {
    localStorage.setItem(SOURCE_COLLAPSED_STORAGE_KEY, String(state.sourceCollapsed));
  } catch {
    // Ignore storage failures; the width should still work in-memory.
  }
}

function saveDraft(): void {
  if (!state.sourceText) {
    return;
  }

  try {
    localStorage.setItem(DRAFT_STORAGE_KEY, state.sourceText);
  } catch {
    // Ignore storage failures (quota / private mode); editing still works in-memory.
  }
}

function loadDraft(): string | null {
  try {
    const value = localStorage.getItem(DRAFT_STORAGE_KEY);
    return typeof value === "string" && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

function clearDraft(): void {
  try {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

function pruneCollapsedNodeIds(): void {
  const validIds = new Set(state.docNodes.filter((node) => node.type === "heading").map((node) => node.id));
  let changed = false;

  for (const id of [...state.collapsedNodeIds]) {
    if (!validIds.has(id)) {
      state.collapsedNodeIds.delete(id);
      changed = true;
    }
  }

  if (changed) {
    saveCollapsedNodeIds();
  }
}

function searchableText(node: DocNode): string {
  if (node.type === "heading") {
    return node.text;
  }

  if (node.type === "paragraph") {
    return formatValue(node.value);
  }

  if (node.type === "list") {
    return node.items.join("\n");
  }

  if (node.type === "table") {
    return [
      node.columns.join("\n"),
      ...node.rows.map((row) => node.columns.map((column) => formatValue(row[column])).join("\n"))
    ].join("\n");
  }

  if (node.type === "image" || node.type === "file") {
    return [node.data.name, node.data.description, node.data.ext, node.data.mime]
      .map((value) => formatValue(value as JsonValue))
      .join("\n");
  }

  if (node.type === "html") {
    return [node.data.content, node.data.description]
      .map((value) => formatValue(value as JsonValue))
      .join("\n");
  }

  if (node.type === "code") {
    return [node.data.language, node.data.content, node.data.description]
      .map((value) => formatValue(value as JsonValue))
      .join("\n");
  }

  return JSON.stringify(node.value);
}

function getNode(id: string | undefined): DocNode | undefined {
  return state.docNodes.find((node) => node.id === id);
}

function element(tagName: string, className = "", text = ""): HTMLElement {
  const item = document.createElement(tagName);

  if (className) {
    item.className = className;
  }

  if (text) {
    item.textContent = text;
  }

  return item;
}

function makeEditable(item: HTMLElement): void {
  item.setAttribute("contenteditable", "plaintext-only");
}

function readEditableText(item: HTMLElement): string {
  return item.innerText.replace(/\r\n/g, "\n");
}

function formatValue(value: JsonValue | undefined): string {
  if (value === null) {
    return "null";
  }

  if (typeof value === "undefined") {
    return "";
  }

  if (isPrimitive(value)) {
    return String(value);
  }

  return JSON.stringify(value);
}

function parseEditedValue(original: JsonValue | undefined, text: string): JsonValue {
  if (typeof original === "number") {
    const next = Number(text);
    return Number.isFinite(next) ? next : text;
  }

  if (typeof original === "boolean") {
    if (text.trim() === "true") {
      return true;
    }

    if (text.trim() === "false") {
      return false;
    }

    return text;
  }

  if (original === null) {
    return text.trim() === "null" ? null : text;
  }

  return text;
}

function isPrimitive(value: JsonValue): value is JsonPrimitive {
  return value === null || ["string", "number", "boolean"].includes(typeof value);
}

function isPlainObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEditableObject(value: unknown): value is JsonObject {
  return isPlainObject(value);
}

function isImageWrapper(value: JsonValue): value is JsonObject {
  return isPlainObject(value) && isPlainObject(value["::img"]);
}

function isPureImageWrapper(value: JsonValue): value is JsonObject {
  return isImageWrapper(value) && Object.keys(value).length === 1;
}

function isFileWrapper(value: JsonValue): value is JsonObject {
  return isPlainObject(value) && isPlainObject(value["::file"]);
}

function isPureFileWrapper(value: JsonValue): value is JsonObject {
  return isFileWrapper(value) && Object.keys(value).length === 1;
}

function isHtmlWrapper(value: JsonValue): value is JsonObject {
  return isPlainObject(value) && isPlainObject(value["::html"]);
}

function isPureHtmlWrapper(value: JsonValue): value is JsonObject {
  return isHtmlWrapper(value) && Object.keys(value).length === 1;
}

function isCodeWrapper(value: JsonValue): value is JsonObject {
  return isPlainObject(value) && isPlainObject(value["::code"]);
}

function isPureCodeWrapper(value: JsonValue): value is JsonObject {
  return isCodeWrapper(value) && Object.keys(value).length === 1;
}

function nodeId(path: JsonPath, suffix: string): string {
  return `${suffix}:${path.map(String).join("/") || "root"}`;
}

function getEditableFieldPath(node: DocNode): JsonPath {
  const last = node.path[node.path.length - 1];

  if (last === "::img" || last === "::file" || last === "::html" || last === "::code") {
    return node.path.slice(0, -1);
  }

  return node.path;
}

function pathToString(path: JsonPath): string {
  if (path.length === 0) {
    return "$";
  }

  return `$${path
    .map((segment) => (typeof segment === "number" ? `[${segment}]` : `.${segment}`))
    .join("")}`;
}

function getString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function getDisplayScale(data: JsonObject): number {
  const value = Number(data.displayScale);
  return clamp(Number.isFinite(value) ? value : 100, 1, 200);
}

function getImageAlign(data: JsonObject): AlignMode {
  return data.align === "left" || data.align === "right" || data.align === "center"
    ? data.align
    : "center";
}

function getCodeLanguage(data: JsonObject): string {
  return getString(data.language) || "text";
}

function dataUrl(data: JsonObject, kind: "image" | "file"): string {
  const content = getString(data.content);
  const mime = getString(data.mime) || (kind === "image" ? "image/png" : "application/octet-stream");

  if (content.startsWith("data:")) {
    return content;
  }

  return `data:${mime};base64,${content}`;
}

function sanitizeHtml(html: string): string {
  const template = document.createElement("template");
  template.innerHTML = html;

  const allowedTags = new Set([
    "A",
    "B",
    "BR",
    "CODE",
    "DIV",
    "EM",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "LI",
    "OL",
    "P",
    "PRE",
    "SECTION",
    "SPAN",
    "STRONG",
    "TABLE",
    "TBODY",
    "TD",
    "TH",
    "THEAD",
    "TR",
    "UL"
  ]);
  const allowedAttrs = new Set(["href", "title", "target", "rel", "colspan", "rowspan"]);

  for (const node of Array.from(template.content.querySelectorAll("*"))) {
    if (!allowedTags.has(node.tagName)) {
      node.replaceWith(document.createTextNode(node.textContent || ""));
      continue;
    }

    for (const attribute of Array.from(node.attributes)) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim();

      if (!allowedAttrs.has(name) || name.startsWith("on")) {
        node.removeAttribute(attribute.name);
        continue;
      }

      if (name === "href" && !isSafeUrl(value)) {
        node.removeAttribute(attribute.name);
      }
    }

    if (node.tagName === "A") {
      node.setAttribute("rel", "noreferrer");
    }
  }

  return template.innerHTML;
}

function isSafeUrl(value: string): boolean {
  return /^(https?:|mailto:|#|\/)/i.test(value);
}

function validateJson(value: JsonValue): string[] {
  const messages: string[] = [];
  visitForValidation(value, [], messages);
  return messages;
}

interface SourceKeyIssue {
  path: string;
  key: string;
}

// Scans raw source text for object keys that appear more than once within the
// same object literal. JSON.parse silently merges duplicates, so the parsed
// value cannot reveal them; this lightweight tokenizer walks the text once.
function findDuplicateKeys(sourceText: string): SourceKeyIssue[] {
  const issues: SourceKeyIssue[] = [];
  const keyCounts: Map<string, number>[] = [];
  const pathStack: string[] = [];
  let pos = 0;
  let pendingKey: string | undefined;

  const skipWs = (): void => {
    while (pos < sourceText.length) {
      const ch = sourceText[pos];

      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
        pos += 1;
        continue;
      }

      // Defensively skip comments (not valid JSON, but avoids misdetection).
      if (ch === "/" && sourceText[pos + 1] === "*") {
        pos += 2;
        while (pos < sourceText.length && !(sourceText[pos] === "*" && sourceText[pos + 1] === "/")) {
          pos += 1;
        }
        pos += 2;
        continue;
      }

      if (ch === "/" && sourceText[pos + 1] === "/") {
        while (pos < sourceText.length && sourceText[pos] !== "\n") {
          pos += 1;
        }
        continue;
      }

      break;
    }
  };

  const readString = (): string | undefined => {
    if (sourceText[pos] !== '"') {
      return undefined;
    }

    let result = "";
    pos += 1;

    while (pos < sourceText.length) {
      const ch = sourceText[pos];

      if (ch === "\\") {
        const next = sourceText[pos + 1];

        if (next === "u") {
          const hex = sourceText.slice(pos + 2, pos + 6);
          result += String.fromCodePoint(parseInt(hex, 16) || 0);
          pos += 6;
          continue;
        }

        result += next ?? "";
        pos += 2;
        continue;
      }

      if (ch === '"') {
        pos += 1;
        return result;
      }

      result += ch;
      pos += 1;
    }

    return undefined;
  };

  // Skip a single JSON value (string/number/keyword/object/array), used to
  // advance past a value so its inner keys are not mistaken for sibling keys.
  const skipValue = (): void => {
    skipWs();
    const ch = sourceText[pos];

    if (ch === '"') {
      readString();
      return;
    }

    if (ch === "{" || ch === "[") {
      const open = ch;
      const close = open === "{" ? "}" : "]";
      let depth = 1;
      pos += 1;

      while (pos < sourceText.length && depth > 0) {
        const c = sourceText[pos];

        if (c === '"') {
          readString();
          continue;
        }

        if (c === open) {
          depth += 1;
        } else if (c === close) {
          depth -= 1;
        }

        pos += 1;
      }

      return;
    }

    // number / true / false / null
    while (pos < sourceText.length) {
      const c = sourceText[pos];

      if (c === "," || c === "]" || c === "}" || c === " " || c === "\n" || c === "\r" || c === "\t") {
        break;
      }

      pos += 1;
    }
  };

  while (pos < sourceText.length) {
    skipWs();
    const ch = sourceText[pos];

    if (ch === undefined) {
      break;
    }

    if (ch === "{") {
      keyCounts.push(new Map());
      pos += 1;
      continue;
    }

    if (ch === "}") {
      const finished = keyCounts.pop();
      pathStack.pop();

      if (finished && pendingKey !== undefined && finished.get(pendingKey) === undefined) {
        // pendingKey was a key that opened a nested object; clean up nothing.
      }

      pendingKey = undefined;
      pos += 1;
      continue;
    }

    if (ch === '"') {
      const str = readString();
      skipWs();

      if (sourceText[pos] === ":") {
        pos += 1;
        skipWs();
        const valueStart = sourceText[pos];
        const depth = keyCounts.length - 1;
        const current = keyCounts[depth];

        if (current && str !== undefined) {
          const count = current.get(str) ?? 0;
          current.set(str, count + 1);

          if (count >= 1) {
            const where = pathStack.length > 0 ? pathStack.join(" > ") : "(根)";
            issues.push({ path: where, key: str });
          }
        }

        if (valueStart === "{") {
          if (str !== undefined) {
            pathStack.push(str);
          }

          // Let the main loop consume the "{" to push a fresh keyCounts map.
          continue;
        }

        skipValue();
        continue;
      }

      continue;
    }

    pos += 1;
  }

  return issues;
}

function visitForValidation(value: JsonValue, path: JsonPath, messages: string[]): void {
  if (isPureImageWrapper(value)) {
    const data = value["::img"] as JsonObject;
    if (!getString(data.content)) {
      messages.push(`${pathToString(path)} 图片缺少 content。`);
    }
    if (!["left", "center", "right", undefined].includes(data.align as string | undefined)) {
      messages.push(`${pathToString(path)} 图片 align 不是 left/center/right。`);
    }
    const scale = Number(data.displayScale);
    if (data.displayScale !== undefined && (!Number.isFinite(scale) || scale <= 0)) {
      messages.push(`${pathToString(path)} 图片 displayScale 应为正数。`);
    }
    return;
  }

  if (isPureFileWrapper(value)) {
    const data = value["::file"] as JsonObject;
    if (!getString(data.content)) {
      messages.push(`${pathToString(path)} 附件缺少 content。`);
    }
    if (!getString(data.name)) {
      messages.push(`${pathToString(path)} 附件缺少 name。`);
    }
    return;
  }

  if (isPureHtmlWrapper(value)) {
    const data = value["::html"] as JsonObject;
    const content = getString(data.content);
    if (!content) {
      messages.push(`${pathToString(path)} HTML 缺少 content。`);
    } else if (sanitizeHtml(content) !== content) {
      messages.push(`${pathToString(path)} HTML 包含不安全或不支持的标签/属性，渲染时会被清理。`);
    }
    return;
  }

  if (isPureCodeWrapper(value)) {
    const data = value["::code"] as JsonObject;
    if (!getString(data.content)) {
      messages.push(`${pathToString(path)} 代码对象缺少 content。`);
    }
    if (!getString(data.language)) {
      messages.push(`${pathToString(path)} 代码对象缺少 language。`);
    }
    return;
  }

  if (Array.isArray(value)) {
    if (value.every(isPlainObject)) {
      const columns = collectColumns(value as JsonObject[]);
      for (const [index, row] of (value as JsonObject[]).entries()) {
        for (const column of columns) {
          if (!Object.hasOwn(row, column)) {
            messages.push(`${pathToString([...path, index])} 表格行缺少列 ${column}。`);
          }
        }
      }
    }

    value.forEach((item, index) => visitForValidation(item, [...path, index], messages));
    return;
  }

  if (isPlainObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (key.trim().length === 0) {
        messages.push(`${pathToString(path)} 存在空白的键名。`);
      }
      visitForValidation(child, [...path, key], messages);
    }
  }
}

function applyImageDisplayScale(image: HTMLImageElement, scale: number): void {
  const apply = () => {
    if (image.naturalWidth > 0) {
      image.style.width = `${Math.round(image.naturalWidth * (scale / 100))}px`;
    }
  };

  image.addEventListener("load", apply, { once: true });

  if (image.complete) {
    apply();
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function optionalNumber(value: string | undefined): number | undefined {
  if (typeof value === "undefined") {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function cssEscape(value: string): string {
  return globalThis.CSS?.escape ? globalThis.CSS.escape(value) : value.replace(/"/g, '\\"');
}
