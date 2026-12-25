<div align="center">

简体中文 | [English](./README.en.md)

<img src="./src-tauri/icons/icon.png" alt="KomaBind Logo" width="128" />

<h1>KomaBind</h1>

**把散页漫画，装订成一本。**

把散页漫画打包成 **CBZ** 的本地桌面工具（Windows / macOS），支持批量、页序调整与分话打包，可直接导入 Tachiyomi / Komga / Kavita。

</div>

## 功能

- **导入**：扫描文件夹（一级子目录 = 一本）、选多图创建，或直接拖入窗口。已有任务可点「添加图片」多选图片文件，或选择文件夹批量添加（递归读取并按文件夹路径自然排序，可勾选「每个子文件夹建一话」，追加后支持撤销）。
- **编辑**：自然排序、拖拽 / 箭头调序、行内重命名、增删页可撤销、双击大图预览。
- **分话**：在分话视图或列表/网格勾选页面建「话」，一话一 CBZ；可拖动单页或已选多页在话与未分组间移动（移空的话自动移除，可撤销）。分话视图支持双击大图查看（缩放、翻页、删除、裁剪）、悬停重命名/删除、组内拖拽排序、跨话拖到目标页前后插入；拖动话头部左侧手柄（或右键话头部「上移 / 下移」）可调整话的排列顺序，排序后未改名的默认名话（如「第一话」「第二话」）按出现顺序自动重新编号，自定义命名的话不占编号也不改名，排序与改名可整体撤销（未分组固定在末尾，不参与排序）。把页面拖到底部「新建一话」投放区，或在「未分组」上悬停片刻，即可创建新话并自动进入改名。右键任意图片可「添加到话 ▸」「移出话（变为未分组）」或「新建话并移入」；选择分话模式下只要有勾选页面，右键任意图片、话头部或空白处均作用于全部已选页（可跨多话，菜单顶部显示已选页数），空白/头部右键仍可新建空话。
- **回收站**：删除单页或从侧栏移除整本任务时自动暂存到侧栏底部「回收站」（仅保留本次运行，退出后自动清空）。记录按原任务折叠分组，单页记录跨多个原话时自动按原话分小节，整本任务卡片置顶并可展开只读预览；支持还原到原任务原页位与原话（原任务不存在时按快照重建）、彻底删除与清空回收站（仅清除记录，不删除磁盘原图）。删除提示条的「撤销」会同步清除对应回收站记录。
- **裁剪**：全屏查看器内拖动裁剪框（自由或 1:1 / 3:4 / 4:3 / 2:3），可把同一比例区域应用到本话 / 已选 / 全部页面；非破坏性（不改原图），支持撤销，导出时按原格式重编码；GIF 暂不支持。
- **输出**：补零重命名、`ComicInfo.xml`、阅读方向、STORE 流式写 ZIP（不二次压缩）。
- **体验**：缩略图缓存与预热、浅 / 深 / 纯黑主题、多语言界面：简体中文、繁體中文、English、日本語、한국어、Français、Deutsch、Español（默认跟随系统，可在「设置 → 外观 → 语言」切换；更多语言见「其他语言」下拉）、关闭行为可选（每次询问 / 最小化到系统托盘 / 直接退出）、系统托盘常驻、单实例唤醒、应用内验签更新。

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
src/          # React + TS 前端（src/i18n 为多语言词典与后端提示映射）
src-tauri/    # Rust 后端（scanner / packer / comicinfo / thumbnails / access / lib）
scripts/      # DMG、latest.json 与签名相关脚本
```

## 安全与合规

[MIT](./LICENSE) 开源，无第三方素材；安装包随附 `LICENSE` 与 [第三方许可证清单](./THIRD-PARTY-LICENSES.md)（依赖升级后运行 `npm run licenses` 刷新）；纯本地处理，路径白名单校验且仅输出 `.cbz`，更新包公钥验签；未做 Windows 代码签名与 Apple 公证。详见 [SECURITY.md](./SECURITY.md) 与 [CONTRIBUTING.md](./CONTRIBUTING.md)。

## 免责声明

**使用本项目即表示你已阅读、理解并同意以下全部内容。**

- **用途定位**：KomaBind 仅是一个纯本地的漫画图片整理与打包工具，**不提供、不托管、不传播**任何漫画内容，也不提供下载源、爬虫、破解或绕过平台限制的功能；除检查更新外不联网，所有图片处理均在本机完成。
- **版权与授权**：你导入的图片版权归原作者与权利人所有。请确保你对所处理的内容拥有合法权利或已获授权，仅用于个人阅读、备份等合法用途；不得利用本工具制作或传播盗版内容。因你处理的内容或使用方式引发的版权纠纷及其他法律责任，由使用者自行承担，与项目作者及贡献者无关。
- **按现状提供**：本项目按 [MIT](./LICENSE) 许可「按现状」提供，不附带任何明示或默示担保。打包、裁剪、重命名、覆盖导出等操作可能改动或替换文件，请事先备份原图；因使用或无法使用本软件造成的文件损坏、数据丢失、阅读器兼容性问题及其他损失，均由使用者自行承担。
- **第三方组件**：本软件包含第三方开源组件并依赖系统 WebView，生成的 CBZ 也可能被 Tachiyomi / Komga / Kavita 等第三方阅读器读取；这些组件与软件由各自提供方负责。
- **发布与更新**：安装包未做 Windows 代码签名与 Apple 公证，更新仅来自官方 Releases，下载后请核对 `SHA256SUMS.txt` 与 `.sig`。

完整条款（含英文版）见 [DISCLAIMER.md](./DISCLAIMER.md)。

[MIT](./LICENSE) © KomaBind contributors
