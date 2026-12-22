# KomaBind

把散页漫画图片打包成 **CBZ** 漫画包的桌面工具。支持批量任务、页序调整与 ComicInfo 元数据，Tachiyomi / Komga / Kavita 等阅读器可直接导入。

跨平台（Windows / macOS），纯本地处理：图片不上传，界面不加载任何外部字体或 CDN 资源；仅在用户主动点击「检查更新」时请求 GitHub API 查询版本信息。基于 **Tauri 2 + Rust + React + TypeScript**。

## 功能特性

- **双入口建任务**
  - 扫描文件夹：选一个根目录，每个第一层子目录自动成为一本，批量打包。
  - 创建任务：弹窗选择「文件夹」或「图片（可多选）」，扫描后显示页数并预填默认任务名（文件夹名 / 第一张图片名），确认命名后创建一本。
- **页序调整**：首次按文件名自然排序（2 在 10 前），支持拖拽排序、上下箭头微调；工具条**排序分段胶囊**：左半选择字段（文件名（自然排序）/ 修改时间 / 创建时间 / 文件大小 / 原始顺序），右半独立 ↑/↓ 方向按钮点一下立即翻转正/倒序（悬停气泡提示当前方向与点击效果），切换字段重置为升序，偏好跨启动记忆。
- **增删页面**：页序区右上角「＋ 添加图片」可向当前任务追加图片（自动去重、追加到末尾）；列表/网格中悬停每页可移除单页（仅移出打包列表，不动磁盘文件），提示条支持一键撤销。
- **行内重命名**：左侧任务名、右侧页面文件名均支持**双击**或悬停**铅笔图标**行内改名（Enter/失焦保存，Esc 取消）；任务名同时作为导出文件名，页面改名会同步重命名磁盘文件（自动保留扩展名，校验非法字符与重名）。
- **大图查看器**：列表/网格中**双击缩略图**打开全屏遮罩 Lightbox，默认适应窗口；支持上一张/下一张（按钮与 ← →）、滚轮与按钮缩放、放大后拖拽平移、适应窗口 / 1:1 切换、底部信息条（页码 / 文件名 / 像素尺寸 / 缩放比例）；Esc 关闭，工具栏可删除当前页（自动跳下一张，可撤销）。
- **元数据**：书名（兼作输出文件名）、作者、系列、卷号。
- **阅读方向**：从左往右 / 从右往左（日漫）。
- **补零重命名**：页面命名为 `001`、`002`…，避免阅读器按字典序把第 10 页排到第 2 页前。
- **ComicInfo.xml**：写入书名、作者、系列、卷号、页数、阅读方向；日漫右翻依赖此文件。
- **STORE 流式写入**：ZIP 不二次压缩，画质与体积≈原图之和，且不把整本读进内存，超大本也不会爆内存。
- **设置与外观**：左下角「设置」打开「左侧分类导航 + 右侧内容」设置窗口；外观页支持颜色主题（浅色 / 深色 / 跟随系统）、强调色（7 种预设色板）、界面密度（标准 / 紧凑）、动态效果（标准 / 减弱）与恢复默认；另含关于与更新页；「检查更新」会向 GitHub Releases API 查询最新版本，展示更新日志并提供下载入口（不自动下载安装）。
- **沉浸式页序**：页序满幅显示，顶部悬浮工具条（书名/页数/列表·网格切换/排序分段胶囊/添加图片），右下角「书籍信息 · 选项」悬浮按钮打开右侧抽屉编辑元数据与打包选项。

## 输入与输出

| 输入 | 输出 |
| --- | --- |
| 多张图片（JPG / PNG / WebP / GIF / BMP） | 单个 `.cbz` 漫画包 |
| 整个文件夹（递归读入） | 批量时每本输出为 `输出目录/书名.cbz` |

CBZ 本质是 ZIP，扩展名可互改，改回 `.zip` 可用任意解压软件打开。

## 下载

前往 [Releases](https://github.com/MGLinkG/KomaBind/releases) 下载对应平台的安装包。

> ⚠️ **macOS 用户**：v1 版本未做 Apple 签名公证，首次打开可能被 Gatekeeper 拦截。请**右键点击应用 → 打开 → 打开**即可。后续版本会视情况加入签名。

## 从源码构建

### 环境要求

- [Node.js](https://nodejs.org/) 22+
- [Rust](https://www.rust-lang.org/tools/install) stable（通过 rustup 安装）
- macOS：Xcode Command Line Tools；Windows：Microsoft C++ Build Tools

### 步骤

```bash
# 1. 安装前端依赖
npm install

# 2. 开发模式（热更新）
npm run tauri:dev

# 3. 打包发布产物（在 src-tauri/target/release/bundle 下）
npm run tauri:build

# 4. 可选：类型检查与单元测试
npm run typecheck              # TypeScript 类型检查
npm test                       # 前端单元测试（Vitest）
(cd src-tauri && cargo test)   # Rust 单元测试
```

产物位置：
- macOS：`src-tauri/target/release/bundle/macos/KomaBind.app`
- Windows：`src-tauri/target/release/bundle/nsis/*.exe`

### 生成安装程序

| 平台 | 本地命令 | 产物 |
| --- | --- | --- |
| macOS (Apple Silicon) | `npm run build:dmg` | `src-tauri/target/release/bundle/dmg/KomaBind_<版本>_aarch64.dmg`（UDZO） |
| Windows | 在 Windows 上执行 `npm run tauri:build` | `src-tauri/target/release/bundle/nsis/KomaBind_<版本>_x64-setup.exe` |

> `scripts/build-dmg.sh` 用系统 `hdiutil` 生成标准 DMG，绕开 Tauri 内置 `bundle_dmg.sh` 在部分沙箱 `grep` 环境下的正则兼容问题。macOS 无法直接交叉编译 Windows NSIS 安装包。

**推荐：用 CI 一次产出双平台安装程序并附加到 Release**。推送 `v*` 标签（或在 Actions 页手动触发 `Release` 并填写 `tag`，如 `v0.1.1`），工作流会并行构建 macOS universal DMG 与 Windows NSIS exe，并自动附加到对应 GitHub Release：
```bash
git tag v0.1.2
git push origin v0.1.2
```

## 使用说明

1. **建任务**：点「扫描文件夹」选择漫画根目录（每个子目录 = 一本），或点「创建任务」选择文件夹/图片并确认任务名。
2. **调页序**：拖拽行或用上下箭头微调；工具条上的排序分段胶囊左半选择字段（文件名/修改时间/创建时间/文件大小/原始顺序），右半箭头点一下翻转正/倒序。
3. **填信息**：点右下角「书籍信息 · 选项」，填写书名、作者、系列、卷号，选择阅读方向与打包开关。
4. **打包**：「打包当前为 CBZ」导出单本；「批量打包全部」把所有任务导出到指定目录（同名书籍自动追加 `_2`、`_3`）。

### 两个关键开关

- **补零重命名**：建议保持开启，修正 `1、10、2` 的翻页乱序。
- **ComicInfo.xml**：媒体库展示与日漫右翻都依赖它；不需要时可关闭，只打包图片。

## 项目结构

```
koma-bind/
├── src/                  # 前端（React + TS）
│   ├── components/       # 任务队列、页序拖拽、元数据表单等
│   ├── lib/              # Tauri API 封装、主题管理
│   ├── styles/           # 设计系统 token + 组件样式（浅/深主题）
│   └── App.tsx
├── src-tauri/            # Rust 后端
│   └── src/
│       ├── scanner.rs    # 目录扫描、图片过滤、自然排序
│       ├── packer.rs     # CBZ 打包（STORE 流式写 ZIP、补零重命名）
│       ├── comicinfo.rs  # ComicInfo.xml 生成
│       ├── models.rs     # 数据模型
│       └── lib.rs        # Tauri commands
└── .github/workflows/    # Tag 触发，自动构建 Win/Mac 并发布 Release
```

## 技术栈

Tauri 2 · Rust（zip / walkdir / natord）· React 18 · TypeScript · Vite · dnd-kit（拖拽排序）· Vitest（单元测试）

## 开源协议

[MIT](./LICENSE) © KomaBind contributors
