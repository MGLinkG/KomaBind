<div align="center">

[简体中文](./README.md) | English

<img src="./src-tauri/icons/icon.png" alt="KomaBind Logo" width="128" />

<h1>KomaBind</h1>

**Bind loose manga pages into a single book.**

A local desktop app (Windows / macOS) that packs loose manga images into **CBZ** archives, with batch processing, page reordering, and per-chapter packing. The output imports directly into Tachiyomi / Komga / Kavita.

</div>

## Features

- **Flexible import**: scan a folder (each first-level subfolder becomes one book), pick multiple images, drag folders / images / `.cbz` files into the window, or import existing CBZ archives after previewing page counts, folder groups, and `ComicInfo.xml` (with batch title numbering and optional renaming of original files). Extracted pages are cached locally and can be written back to the source CBZ.
- **Page editing**: natural sorting, drag or arrow reordering, inline renaming, undoable add/remove, and a full-screen viewer with zoom.
- **Chapters**: group selected pages into chapters—one chapter, one CBZ—with in-chapter and cross-chapter drag sorting, chapter ordering / renaming / merging, multi-select, collapse, and filename options.
- **Non-destructive cropping**: freeform or preset aspect-ratio crop boxes that can be applied to the current chapter, selected pages, or all pages; originals stay untouched, edits are undoable, and pages are re-encoded on export (GIF not supported yet).
- **Output**: zero-padded renaming, `ComicInfo.xml`, reading direction, and streaming STORE ZIP writing (no re-compression), ready for Tachiyomi / Komga / Kavita.
- **Thoughtful workflow**: automatic workspace save and restore, session recycle bin with undo, thumbnail cache and prewarming, light / dark / pure-black themes, 8 interface languages, system tray and single-instance activation, and signature-verified in-app updates installed on your schedule.

Supports JPG / PNG / WebP / GIF / BMP input and `.cbz` import/export; everything runs locally except update checks.

## Usage

1. Scan a folder, drag images in, or import a CBZ to create a task, then adjust the page order.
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
src-tauri/    # Rust backend (scanner / packer / comicinfo / thumbnail / cbz / access / lib)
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
