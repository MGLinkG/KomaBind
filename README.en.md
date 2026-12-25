<div align="center">

[简体中文](./README.md) | English

<img src="./src-tauri/icons/icon.png" alt="KomaBind Logo" width="128" />

<h1>KomaBind</h1>

**Bind loose manga pages into a single book.**

A local desktop app (Windows / macOS) that packs loose manga images into **CBZ** archives, with batch processing, page reordering, and per-chapter packing. The output imports directly into Tachiyomi / Komga / Kavita.

</div>

## Features

- **Import**: scan a folder (each first-level subfolder becomes one book), create a task from multiple images, or drag files straight into the window (folders, images, and `.cbz` files are supported). In an existing task, click "Add images" to pick image files, add from folders in bulk (recursively, sorted naturally by folder path, with an option to create one chapter per subfolder; the append can be undone), or "Add from CBZ".
- **CBZ import**: import single or multiple CBZ files from the sidebar "Import CBZ", the create dialog's "Import CBZ archives", by dragging `.cbz` files into the window, or via "Add images → Add from CBZ". Before importing you get a preview with the page count, first-level folder groups, and `ComicInfo.xml` metadata (Title / Series / Writer / Volume / Manga; when the title is missing the file name is used); failed archives are reported individually and skipped. In task-creation mode you can also edit each title inline and batch-number titles (default "01. Title"; configurable start number, zero-padding, and separator, toggleable at any time; affects only task titles and export names, counting only importable archives in list order), and optionally "Also rename the original CBZ files" to rename each original file on disk after the new title (file name only, contents unchanged; on conflicts choose auto-suffix / skip and notify / overwrite existing file, default auto-suffix). Pages are extracted into the app data folder (kept across restarts and updates; the original CBZ contents are left untouched), sorted naturally by their path inside the archive, ignoring hidden files, `__MACOSX`, non-image entries, and encrypted entries (encrypted archives are rejected), with entry-count and size limits. Each CBZ becomes one task you can reorder, rename, split into chapters, crop, and delete as usual; check "Create a chapter per subfolder" to group pages by the archive's first-level folders. The task remembers its source CBZ so you can click "Overwrite original CBZ" to write it back in the current page order with your packing options (after confirmation; written to a temp file and atomically swapped, so a failure never corrupts the original).
- **Edit**: natural sorting, reorder by drag or arrow buttons, inline renaming, add/remove pages with undo, and double-click full-screen preview.
- **Chapters**: select pages in the Chapters view or List/Grid view to create a chapter—one chapter, one CBZ. Drag single pages or a group of selected pages between chapters and Unassigned (emptied chapters are removed automatically, with undo). The Chapters view supports zoom just like List/Grid (toolbar −/slider/+/click percentage to reset, or Ctrl/⌘ + mouse wheel; its own remembered level, 100% by default, 60%–200%), scaling the thumbnail grid, text, and action buttons proportionally. In the Chapters view, click a thumbnail directly to toggle its selection (plain click toggles, so you can deselect individual pages after Select all; Ctrl/⌘ click clears and selects only that page, Shift selects a range, clicking blank space or pressing Esc clears the selection; double-click still opens the viewer). Once pages are selected, the top action bar shows the selected count and offers "Select all / Invert selection / Clear / Move to chapter… / New chapter… / Done" (deselecting down to 0 pages keeps the bar open until you click "Done" or press Esc), and each chapter header offers "Select chapter / Deselect chapter"; "Move to chapter…" opens a dialog listing target chapters, including empty ones with page counts (confirmed moves can be undone), and "New chapter…" reuses the naming dialog with default name, number prefix, and original-chapter impact preview; you can also drag the selected pages as a group or use the right-click batch actions. In Chapters view you can double-click a thumbnail to open the full-size viewer (zoom, page through, delete, crop; by default page turning stays within the current chapter or unassigned pages, and can be switched to whole-book page order in Settings → More options → Page-turning range in the chapters view viewer), rename or delete pages on hover, reorder pages within a chapter, or drop pages before/after a target page in another chapter. The toolbar "Sort by name" button organizes chapters by chapter name in natural order (numeric-aware, case-insensitive, similar names adjacent, default-named chapters ordered by their number; first click sorts ascending, clicking again switches to descending; 0-page empty chapters take part, Unassigned stays last; default-named chapters are auto-renumbered to their new positions and the whole sort can be undone). Drag the handle on the left of a chapter header (or right-click the header and choose "Move up" / "Move down") to reorder chapters; after reordering, default-named chapters that were never renamed (such as "Chapter 1", "Chapter 2") are renumbered automatically in order, while custom-named chapters keep their names and do not take a number (Unassigned stays last and is not sortable; both the reorder and the renames can be undone as one step). Each chapter header has a collapse chevron on the left to fold/unfold that chapter, and the toolbar provides "Collapse all / Expand all" for one-click toggling; collapsing only hides the thumbnail grid—the header keeps the chapter name, page count, range, and export/rename/delete buttons, still accepts dropped pages, and shows "N pages selected" when it contains selected pages (collapse state is kept per task only for the current session and resets on task switch or restart). The toolbar "Omit book title in file name" toggle (off by default, remembered) makes chapter exports—Export all chapters, per-chapter "Export this chapter", "Save and export CBZ" when creating a chapter, and the chapter parts of "Pack all"—use only the chapter name for both the file name and the title inside the CBZ (e.g. "Chapter 1.cbz"); saved unassigned pages are then simply "Unassigned.cbz", and batch exports automatically avoid existing same-name files in the output folder by appending _2, _3… instead of overwriting; related previews and hints switch accordingly, and turning the toggle off restores "Book-Chaptername.cbz". Use the toolbar button in Chapters view or right-click a chapter header to add a "1. Name" number prefix to every chapter in the current order (original names stay unchanged, including empty chapters); prefixes update automatically after reordering or adding/removing chapters, can be removed in one click with undo, and exported CBZ file names and titles include the prefix. Drop pages onto the bottom zone or hover briefly over Unassigned to create a new chapter, which opens straight into renaming. Right-click any image to "Add to chapter ▸", "Remove from chapter (to Unassigned)", or "New chapter with this page" — the "Add to chapter ▸" submenu has a search box at the top that is focused on open and filters chapters live by displayed name (including any number prefix, ignoring case and surrounding spaces), shows a hint when nothing matches, and supports ↑/↓ to move through results, Enter to move into the first/highlighted chapter, Esc to close the submenu, and × to clear the query; in selection mode, once pages are checked, right-clicking any image, chapter header, or blank area applies to all selected pages (the menu shows the selected count). Right-clicking blank space or a header still creates an empty chapter. Right-click a chapter header and choose "Merge chapters…" to merge other chapters into it: merged pages follow the book page order, the merged chapter stays at the current chapter's position, its name defaults to the current one (or pick any merged chapter's name / type a new name), and the merge can be undone. Creating or renaming a task or chapter (including folder scans, CBZ imports, and custom merge names) with an existing name opens a dialog asking you to change it; leaving it unchanged appends an incrementing " (2)", " (3)" suffix automatically (duplicate checks ignore surrounding spaces and letter case).
- **Recycle Bin**: deleting a page or removing a whole task from the sidebar keeps it in the Recycle Bin at the bottom of the sidebar (current session only; cleared on exit). Records are grouped by their original task; pages from multiple chapters are split into per-chapter sections, while removed tasks appear as pinned cards with an expandable read-only preview. Restore returns pages to their original position and chapter (recreating the task from its snapshot if it no longer exists); Delete permanently and Empty Recycle Bin only clear the bin records and never touch disk files. Undo in the toast also removes the matching Recycle Bin record.
- **Auto-save and update recovery**: the task list, page order, crops, chapters, source CBZ and packing options are saved automatically to the local app data folder shortly after changes (on by default; turn it off and clear the saved snapshot in Settings → General → Task auto-save, which also shows the last save time). Extracted CBZ pages are kept in the app data folder across restarts and updates and are only cleaned up when no task or Recycle Bin record references them anymore. Updates are first downloaded and verified without quitting so you can keep working; you choose when to click "Restart & install". Before any update restart or tray quit the latest task snapshot is saved first, and operations in progress (exporting / importing) block the restart. On launch the previous workspace is restored automatically (missing images or invalid tasks are skipped and reported, with a "Discard restore" action).
- **Cropping**: drag a crop box in the full-screen viewer (free or 1:1 / 3:4 / 4:3 / 2:3) and apply the same relative region to this chapter / selected pages / all pages. Cropping is non-destructive (original files untouched), undoable, and re-encodes on export; animated GIFs are not supported yet.
- **Output**: zero-padded renaming, `ComicInfo.xml`, reading direction, and streaming STORE ZIP writing (no re-compression), plus overwriting the CBZ a task was imported from.
- **Experience**: thumbnail cache and prewarming, light / dark / pure-black themes, Multilingual interface: Simplified Chinese, Traditional Chinese, English, Japanese, Korean, French, German, and Spanish (follows the system language by default; switch in Settings → Appearance → Language, with more under “Other languages”), configurable close behavior (ask every time / minimize to tray / quit directly), system tray support, single-instance activation, and in-app signature-verified updates (downloaded and verified in the background; you decide when to restart and install, and tasks are saved before restarting and restored afterwards).

Supports JPG / PNG / WebP / GIF / BMP input; can import `.cbz` archives (single- or multi-folder layouts); writes `.cbz` output.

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
