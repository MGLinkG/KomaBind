<div align="center">

[简体中文](./README.md) | English

<img src="./src-tauri/icons/icon.png" alt="KomaBind Logo" width="128" />

<h1>KomaBind</h1>

**Bind loose manga pages into a single book.**

A local desktop app (Windows / macOS) that packs loose manga images into **CBZ** archives, with batch processing, page reordering, and per-chapter packing. The output imports directly into Tachiyomi / Komga / Kavita.

</div>

## Features

- **Import**: scan a folder (each first-level subfolder becomes one book), create a task from multiple images, or drag files straight into the window. In an existing task, click "Add images" to pick image files or add from folders in bulk (recursively, sorted naturally by folder path, with an option to create one chapter per subfolder; the append can be undone).
- **Edit**: natural sorting, reorder by drag or arrow buttons, inline renaming, add/remove pages with undo, and double-click full-screen preview.
- **Chapters**: select pages in the Chapters view or List/Grid view to create a chapter—one chapter, one CBZ. Drag single pages or a group of selected pages between chapters and Unassigned (emptied chapters are removed automatically, with undo). In Chapters view you can double-click a thumbnail to open the full-size viewer (zoom, page through, delete, crop), rename or delete pages on hover, reorder pages within a chapter, or drop pages before/after a target page in another chapter. Drag the handle on the left of a chapter header (or right-click the header and choose "Move up" / "Move down") to reorder chapters; after reordering, default-named chapters that were never renamed (such as "Chapter 1", "Chapter 2") are renumbered automatically in order, while custom-named chapters keep their names and do not take a number (Unassigned stays last and is not sortable; both the reorder and the renames can be undone as one step). Drop pages onto the bottom zone or hover briefly over Unassigned to create a new chapter, which opens straight into renaming. Right-click any image to "Add to chapter ▸", "Remove from chapter (to Unassigned)", or "New chapter with this page"; in selection mode, once pages are checked, right-clicking any image, chapter header, or blank area applies to all selected pages (the menu shows the selected count). Right-clicking blank space or a header still creates an empty chapter.
- **Recycle Bin**: deleting a page or removing a whole task from the sidebar keeps it in the Recycle Bin at the bottom of the sidebar (current session only; cleared on exit). Records are grouped by their original task; pages from multiple chapters are split into per-chapter sections, while removed tasks appear as pinned cards with an expandable read-only preview. Restore returns pages to their original position and chapter (recreating the task from its snapshot if it no longer exists); Delete permanently and Empty Recycle Bin only clear the bin records and never touch disk files. Undo in the toast also removes the matching Recycle Bin record.
- **Cropping**: drag a crop box in the full-screen viewer (free or 1:1 / 3:4 / 4:3 / 2:3) and apply the same relative region to this chapter / selected pages / all pages. Cropping is non-destructive (original files untouched), undoable, and re-encodes on export; animated GIFs are not supported yet.
- **Output**: zero-padded renaming, `ComicInfo.xml`, reading direction, and streaming STORE ZIP writing (no re-compression).
- **Experience**: thumbnail cache and prewarming, light / dark / pure-black themes, Multilingual interface: Simplified Chinese, Traditional Chinese, English, Japanese, Korean, French, German, and Spanish (follows the system language by default; switch in Settings → Appearance → Language, with more under “Other languages”), configurable close behavior (ask every time / minimize to tray / quit directly), system tray support, single-instance activation, and in-app signature-verified updates.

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

## Disclaimer

**By using this project you acknowledge that you have read, understood, and agreed to the following.**

- **Purpose**: KomaBind is purely a local tool for organizing manga images you already have and packing them into CBZ archives. It does **not** provide, host, or distribute any manga content, and offers no download sources, scrapers, cracking, or features that bypass platform restrictions. Apart from update checks, it makes no network requests.
- **Copyright and authorization**: Imported images remain the property of their respective authors and rights holders. Ensure you have the legal right or authorization to process them, and use them only for lawful purposes such as personal reading or backup. Do not use this tool to produce or distribute pirated content. Any liability arising from the content you process or how you use the tool rests solely with you.
- **Provided "as is"**: Released under the [MIT License](./LICENSE) "as is", without warranty of any kind. Packing, cropping, renaming, and overwriting exports may modify or replace files, so back up originals first. Any file corruption, data loss, reader compatibility issues, or other damages are your sole responsibility.
- **Third-party components**: The software includes third-party open-source components and relies on the system WebView; generated CBZ files may be read by third-party readers such as Tachiyomi / Komga / Kavita, which are the responsibility of their respective providers.
- **Distribution and updates**: Installers are not code-signed on Windows or notarized by Apple, and updates come only from official Releases. Verify `SHA256SUMS.txt` and `.sig` after downloading.

See [DISCLAIMER.md](./DISCLAIMER.md) for the full terms.

[MIT](./LICENSE) © KomaBind contributors
