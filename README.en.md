<div align="center">

[简体中文](./README.md) | English

<img src="./src-tauri/icons/icon.png" alt="KomaBind Logo" width="128" />

<h1>KomaBind</h1>

**Bind loose manga pages into a single book.**

A local desktop app (Windows / macOS) that packs loose manga images into **CBZ** archives, with batch processing, page reordering, and per-chapter packing. The output imports directly into Tachiyomi / Komga / Kavita.

</div>

## Features

- **Import**: scan a folder (each first-level subfolder becomes one book), create a task from multiple images, or drag files straight into the window.
- **Edit**: natural sorting, reorder by drag or arrow buttons, inline renaming, add/remove pages with undo, and double-click full-screen preview.
- **Chapters**: select pages in the Chapters view or List/Grid view to create a chapter—one chapter, one CBZ. Drag single pages or a group of selected pages between chapters and Unassigned (emptied chapters are removed automatically, with undo).
- **Cropping**: drag a crop box in the full-screen viewer (free or 1:1 / 3:4 / 4:3 / 2:3) and apply the same relative region to this chapter / selected pages / all pages. Cropping is non-destructive (original files untouched), undoable, and re-encodes on export; animated GIFs are not supported yet.
- **Output**: zero-padded renaming, `ComicInfo.xml`, reading direction, and streaming STORE ZIP writing (no re-compression).
- **Experience**: thumbnail cache and prewarming, light / dark / pure-black themes, Multilingual interface: Simplified Chinese, Traditional Chinese, English, Japanese, Korean, French, German, and Spanish (follows the system language by default; switch in Settings → Appearance → Language, with more under “Other languages”), single-instance activation, and in-app signature-verified updates.

Supports JPG / PNG / WebP / GIF / BMP input and `.cbz` output.

## Usage

1. Scan a folder or drag images in to create a task, then adjust the page order.
2. Click "Pack info" to fill in the title, author, and other metadata.
3. Click "Pack current as CBZ", or click "Select chapters" and then "Export all chapters". "Pack all" exports every task.

## Download

Head to [Releases](https://github.com/MGLinkG/KomaBind/releases). Each release ships with `SHA256SUMS.txt` and `.sig`; verifying is recommended:

```bash
shasum -a 256 -c SHA256SUMS.txt                         # macOS / Linux
certutil -hashfile KomaBind_<version>_x64-setup.exe SHA256 # Windows
```

In-app updates are supported since v0.1.2. The macOS build is not notarized; if macOS blocks the first launch, right-click → Open.

## Build from Source

Requires Node.js 22+ and Rust 1.90+ (macOS: Xcode CLT; Windows: MSVC Build Tools).

```bash
npm install
npm run tauri:dev        # development
npm run tauri:build      # build; output under src-tauri/target/release/bundle
npm run typecheck && npm test && (cd src-tauri && cargo test)  # tests
```

macOS DMG: `npm run build:dmg`. Pushing a `v*` tag triggers CI to build installers for both platforms, sign update packages, generate `latest.json` and `SHA256SUMS.txt`, and publish a Release; release builds use `--config src-tauri/tauri.updater.conf.json` and the signing key.

## Project Structure

```
src/          # React + TS frontend (src/i18n holds locale dictionaries and backend message mapping)
src-tauri/    # Rust backend (scanner / packer / comicinfo / thumbnails / access / lib)
scripts/      # DMG, latest.json, and signing scripts
```

## Security & Compliance

Open source under the [MIT License](./LICENSE), with no third-party assets. Installers bundle `LICENSE` and the [third-party license list](./THIRD-PARTY-LICENSES.md) (run `npm run licenses` after updating dependencies); everything runs locally, paths are validated against an allowlist, only `.cbz` is written, and updates are public-key verified. The Windows build is not code-signed and the macOS build is not notarized. See [SECURITY.md](./SECURITY.md) and [CONTRIBUTING.md](./CONTRIBUTING.md) for details.

[MIT](./LICENSE) © KomaBind contributors
