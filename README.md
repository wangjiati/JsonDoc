# JsonDoc

把 JSON 渲染为可读文档的离线编辑器。不再是密密麻麻的键值对，而是把结构化的 JSON 数据排版成标题、段落、列表、表格、图片等文档形态，所见即所得地编辑。

## 特性

**渲染**
- JSON 结构 → 文档视图：标题（按嵌套层级）、段落、列表、表格、特殊对象
- 自动识别：全原始值数组渲染为列表（含有序列表自动识别）、全对象数组渲染为表格
- 特殊对象：`::img` 图片、`::file` 附件、`::html` 富文本、`::code` 代码块
- 表格单元格支持嵌套文档、布尔值渲染为复选框

**编辑**
- 源码视图与文档视图双向同步
- 斜杠命令 `/txt` `/ul` `/tbl` `/img` … 快速插入
- 节点拖拽排序、右键菜单（插入/转换/移动/删除）
- 撤销/重做、搜索（高亮跳转）、结构校验（重复键、空键名、类型一致性）

**数据安全**
- localStorage 自动草稿，刷新/崩溃后恢复未保存内容
- 离开页面前 `beforeunload` 提示，新建/打开有改动时二次确认

**体验**
- 键盘快捷键：`Ctrl+Z/Y` 撤销重做、`Ctrl+S` 保存、`Ctrl+F` 搜索
- 统一 toast 通知、删除/插入后焦点自动迁移
- 纯前端、离线运行，数据不离开本地

## 快速开始

```bash
npm install      # 安装依赖
npm start        # 启动本地预览（scripts/serve.mjs）
```

然后浏览器打开本地地址即可。

```bash
npm run build    # 构建：产出 dist/index.html（单文件）
npm test         # 运行渲染规则测试 + 离线冒烟测试（11 个用例）
```

## 特殊对象

通过保留键 `::` 前缀触发富媒体渲染：

| 键 | 说明 | 关键属性 |
|---|---|---|
| `::img` | 图片（base64） | `content` `displayScale` `align` |
| `::file` | 附件卡片 | `content` `name` `ext` |
| `::html` | 富文本（白名单消毒） | `content` |
| `::code` | 代码块（语法高亮） | `content` `language` |

## 文档

- [`docs/渲染规范.md`](docs/渲染规范.md) — JSON 结构到文档元素的映射规范（独立于应用的协议，可被任意语言实现）
- [`docs/实现规划.md`](docs/实现规划.md) — 项目实现规划
- [`tests/filse/`](tests/filse/) — 11 个渲染规则测试样例

## 技术栈

- TypeScript（单入口 `src/main.ts`）
- CodeMirror 6（源码与代码块编辑）
- esbuild（构建）
- 零运行时框架，纯原生 DOM

## 许可

[MIT License](LICENSE)
