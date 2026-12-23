<div align="center">

<img src="./src-tauri/icons/KomaBind-logo.jpg" alt="KomaBind Logo" width="128" />

<h1>KomaBind</h1>

**把散页漫画，装订成一本。**

把散页漫画打包成 **CBZ** 的本地桌面工具（Windows / macOS），支持批量、页序调整与分话打包，可直接导入 Tachiyomi / Komga / Kavita。

[下载](https://github.com/MGLinkG/KomaBind/releases) · [使用说明](#使用) · [从源码构建](#从源码构建) · [安全](./SECURITY.md) · [贡献](./CONTRIBUTING.md)

![release](https://img.shields.io/github/v/release/MGLinkG/KomaBind?label=release&color=7b75ff)
![downloads](https://img.shields.io/github/downloads/MGLinkG/KomaBind/total?label=downloads&color=7b75ff)
![platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-7b75ff)
![license](https://img.shields.io/badge/license-MIT-7b75ff)

</div>

## 功能

- **导入**：扫描文件夹（一级子目录 = 一本）、选多图创建，或直接拖入窗口。
- **编辑**：自然排序、拖拽 / 箭头调序、行内重命名、增删页可撤销、双击大图预览。
- **分话**：在分话视图或列表/网格勾选页面建「话」，一话一 CBZ；可拖动单页或已选多页在话与未分组间移动（移空的话自动移除，可撤销）。
- **输出**：补零重命名、`ComicInfo.xml`、阅读方向、STORE 流式写 ZIP（不二次压缩）。
- **体验**：缩略图缓存与预热、浅 / 深 / 纯黑主题、单实例唤醒、全中文安装界面、应用内验签更新。

支持 JPG / PNG / WebP / GIF / BMP，输出 `.cbz`。

## 使用

1. 扫描文件夹或拖入图片建任务，调整页序。
2. 点「打包信息」填写书名、作者等元数据。
3. 点「打包当前为 CBZ」，或「选择分话」后「导出全部话」；「批量打包全部」导出所有任务。

## 下载

前往 [Releases](https://github.com/MGLinkG/KomaBind/releases) 下载。附带 `SHA256SUMS.txt` 与 `.sig`，建议核对：

```bash
shasum -a 256 -c SHA256SUMS.txt                         # macOS / Linux
certutil -hashfile KomaBind_<版本>_x64-setup.exe SHA256 # Windows
```

v0.1.2 起支持应用内更新；macOS 未做公证，首次打开若被拦截请右键 → 打开。

## 从源码构建

需 Node.js 22+、Rust 1.90+（macOS：Xcode CLT；Windows：MSVC Build Tools）。

```bash
npm install
npm run tauri:dev        # 开发
npm run tauri:build      # 构建，产物在 src-tauri/target/release/bundle
npm run typecheck && npm test && (cd src-tauri && cargo test)  # 测试
```

macOS DMG：`npm run build:dmg`。推送 `v*` 标签触发 CI 自动构建双平台安装包、更新包签名、`latest.json` 与 `SHA256SUMS.txt` 并发布 Release；发布构建需 `--config src-tauri/tauri.updater.conf.json` 与签名密钥。

## 项目结构

```
src/          # React + TS 前端
src-tauri/    # Rust 后端（scanner / packer / comicinfo / thumbnails / access / lib）
scripts/      # DMG、latest.json 与签名相关脚本
```

## 安全与合规

[MIT](./LICENSE) 开源，无第三方素材；纯本地处理，路径白名单校验且仅输出 `.cbz`，更新包公钥验签；未做 Windows 代码签名与 Apple 公证。详见 [SECURITY.md](./SECURITY.md) 与 [CONTRIBUTING.md](./CONTRIBUTING.md)。

[MIT](./LICENSE) © KomaBind contributors
