# 开发与验证

## 上游与 Reader 调查

从上游 `515cce45bcbf9216aa4298cbd46a27c4c7302a1d` 导入本地基线。原插件通过 `renderToolbar` 找到外层 Reader 文档，注入 CSS、监听原生弹窗，保存全局窗口大小。构建沿用 zotero-plugin-scaffold、原依赖和 AGPL 许可证。[上游源码](https://github.com/jagaldol/zotero-cite-preview-resizer/tree/515cce45bcbf9216aa4298cbd46a27c4c7302a1d)

本机 Zotero 10.0.8 的 Reader 子模块为 `c3d467bfcb9e3a8cacfbbe04c5c7fd1369030a36`。PDF Reader 将指针位置映射为 PDF 坐标，在链接矩形中判断命中。原生 overlay 携带来源 `position` 和解析后的 `destinationPosition`，其中没有专用链接文本字段。插件只在来源矩形中提取字符中心命中的文字。当前 Reader 主分支已将部分链接处理移入 `pdf-page-data.mjs`，并给异步弹窗渲染增加修订号校验。兼容层对照已安装版本，读取私有状态前检查弹窗类型及 PNG 是否匹配。[Zotero 10.0.8](https://github.com/zotero/zotero/tree/10.0.8) · [对应 PDF View](https://github.com/zotero/reader/blob/c3d467bfcb9e3a8cacfbbe04c5c7fd1369030a36/src/pdf/pdf-view.js) · [主分支链接数据处理](https://github.com/zotero/reader/blob/master/src/pdf/pdf-page-data.mjs)

原生渲染器按 PDF 缩放、DPI 和 Canvas 像素上限渲染目标页，裁去外缘空白，再输出 PNG。HTML 预览宽高和目标坐标为裁剪后的 CSS 像素，实际 PNG 像素受 DPI 与 PDF 缩放影响。原生弹窗由 React 管理，打开约延迟 100 毫秒，指针离开后约延迟 500 毫秒关闭，正文滚动还可直接关闭弹窗。预览 DOM 位于外层 Reader，PDF 的滚动和键盘事件发生在嵌套的 PDF.js iframe。插件在每个阅读分屏创建单独面板，普通预览跟随原生生命周期，固定预览保留面板与 PNG，并为对应 PDF iframe 注册 Escape。[原生渲染器](https://github.com/zotero/reader/blob/c3d467bfcb9e3a8cacfbbe04c5c7fd1369030a36/src/pdf/pdf-renderer.js) · [坐标映射](https://github.com/zotero/reader/blob/c3d467bfcb9e3a8cacfbbe04c5c7fd1369030a36/src/pdf/lib/coordinates.js) · [预览组件](https://github.com/zotero/reader/blob/c3d467bfcb9e3a8cacfbbe04c5c7fd1369030a36/src/common/components/view-popup/overlay-popup/preview-popup.js) · [弹窗延迟](https://github.com/zotero/reader/blob/c3d467bfcb9e3a8cacfbbe04c5c7fd1369030a36/src/common/lib/popup-delayer.js)

## 实现顺序

1. 检查上游注入方式、Zotero Reader 生命周期、坐标及 PNG 渲染。
2. 接入独立面板、拖动、缩放、调整大小、工具栏和固定。
3. 加入图表定位、目标历史、适应视图和本地化设置。
4. 用单元测试和实际 Reader 夹具验证、检查 Git Diff、构建，并验证 XPI 根目录。

## 测试结果

| 测试                         | 结果                                                                                                                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node 单元测试                | 7 项通过。覆盖缩放中心、尺寸约束、归一化坐标、链接类型、缓存键、历史序列化和淘汰                                                                                                                                          |
| Zotero 10.0.8 无界面集成测试 | 启动及 PDF 生命周期测试通过。使用 PDF 夹具和 Reader 原生 PNG，向 Reader 注入链接弹窗状态，验证 100 次打开与销毁、工具栏缩放、历史恢复和清除、图链接定位、分屏边界与关闭、固定保留、阻止新预览替换、Escape、禁用及重新启用 |
| 静态检查与正式构建           | `npm run lint:check` 与正式构建通过。构建命令包含 TypeScript 类型检查                                                                                                                                                     |
| 安装包                       | 检查根目录 manifest、bootstrap、脚本、偏好、本地化和许可证                                                                                                                                                                |

真实悬停命中、Pointer Capture、Ctrl/⌘ 滚轮、鼠标拖动和调整大小、Escape、主题、多个文档标签页与重启恢复需要桌面验收。典型论文验收应覆盖图注上下、单双栏、多子图、表格、公式、矢量图和跨页链接。实际输入路径、每个操作系统和不同 DPI 的交互表现独立于夹具测试。

### Windows 无界面测试

在临时测试配置启动 Zotero。最后一项环境变量限制测试工具的清理方式，保留同机已打开的 Zotero 进程。

```powershell
$env:MOZ_HEADLESS = "1"
$env:MOZ_NO_REMOTE = "1"
$env:ZOTERO_PLUGIN_ZOTERO_BIN_PATH = "C:/Program Files/Zotero/zotero.exe"
$env:ZOTERO_PLUGIN_KILL_COMMAND = "ver"
npm test -- --exit-on-finish
```

## 修改文件

- `src/modules/readerPopupStyle.ts` 保留上游样式与偏好，并接入增强组件生命周期。
- `src/modules/preview/` 包含面板交互、Reader 适配、尺寸与坐标计算及历史序列化。
- `addon/content/preferences.*`、`addon/locale/`、`addon/prefs.js` 和 `typings/` 提供偏好、本地化及类型。
- `addon/manifest.json`、`package*.json`、`zotero-plugin.config.ts` 和 `.github/workflows/` 配置新插件标识、构建和持续集成。
- `unit/preview-model.test.mjs` 与 `test/preview-lifecycle.test.ts` 提供计算与 Reader 集成测试。
- `README.md`、`README.en.md`、`CHANGELOG.md` 和本文件记录安装、开发和验收信息。

## 后续优化

先用真实论文完成跨平台交互验收，再研究手动区域框选、双栏和多子图的边界识别，以及在像素预算内按需重新渲染目标区域。
