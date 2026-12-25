import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import TaskEditor, { type EditorView } from "./TaskEditor";
import { setLanguagePref, translate } from "@/i18n";
import type { Chapter, ComicTask, PackOptions } from "@/types";
import type { SortState } from "./SortMenu";

const taskEditorSource = import.meta.glob("./TaskEditor.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const noop = () => {};

const chapters: Chapter[] = [
  { id: "ch1", name: "第一话", paths: ["/comic/001.jpg"] },
  { id: "ch2", name: "第二话", paths: ["/comic/002.jpg"] },
];

const task: ComicTask = {
  id: "t1",
  title: "测试漫画",
  author: "",
  series: "",
  volume: "",
  readingDirection: "RightToLeft",
  pages: [
    { path: "/comic/001.jpg", filename: "001.jpg" },
    { path: "/comic/002.jpg", filename: "002.jpg" },
  ],
  sourceDir: null,
  chapters,
};

const options = {} as PackOptions;
const sortState: SortState = { key: "filename", dir: "asc" };

function render(viewMode: EditorView): string {
  return renderToStaticMarkup(
    <TaskEditor
      task={task}
      options={options}
      viewMode={viewMode}
      renderLimit={500}
      busy={false}
      sortState={sortState}
      onViewModeChange={noop}
      onChange={noop}
      onPagesChange={noop}
      onSortSelect={noop}
      onSortToggleDir={noop}
      onAddImages={noop}
      onRemovePage={noop}
      onRenamePage={noop}
      onOptionsChange={noop}
      onCreateChapter={async () => null}
      onMoveChapterPages={noop}
      onReorderChapters={noop}
      onSetChapterNumbering={noop}
      chapterViewerScope="book"
      onCropPages={noop}
      onRenameChapter={noop}
      onRemoveChapter={noop}
      onExportChapter={noop}
      onExportAllChapters={noop}
      onMergeChapters={noop}
      onToast={noop}
    />,
  );
}

describe("分话视图：缩放、直接选择操作条与移动到话", () => {
  beforeEach(() => {
    setLanguagePref("zh");
  });

  it("分话视图工具条提供缩放控件与独立记忆档位", () => {
    const html = render("chapters");
    expect(html).toContain('aria-label="图片缩放"');
    expect(html).toContain('aria-label="缩放档位"');
    expect(html).toContain("100%");
    expect(html).toContain('max="5"');
    // 分话视图仍显示「添加图片」，但不在常规工具条重复显示「选择分话」
    expect(html).toContain("添加图片");
    expect(html).not.toContain("fb-select");

    const src = Object.values(taskEditorSource)[0] ?? "";
    expect(src).toContain('"komabind.zoom.chapters"');
    expect(src).toContain('defaultZoomIndex("chapters")');
    expect(src).toContain('viewMode === "chapters" ? "chapters" : viewMode === "grid" ? "grid" : "list"');
    expect(src).toContain("zoom={zoom}");
    expect(src).toContain("onZoomStep={zoomStep}");
  });

  it("操作条提供「移动到话…」与「新建话…」入口，并接入选话弹窗与命名弹窗", () => {
    const src = Object.values(taskEditorSource)[0] ?? "";
    expect(src).toContain("availableMoveTargets(task.chapters, selectedPaths, ownerByPath)");
    expect(src).toContain('t("移动到话…")');
    expect(src).toContain('t("新建话…")');
    expect(src).toContain(
      't("单击选择 · Ctrl/⌘ 多选 · Shift 连选 · 拖动已选页移动")',
    );
    expect(src).toContain("viewMode === \"chapters\" && selected.size > 0");
    expect(src).toContain("<MoveToChapterDialog");
    expect(src).toContain("onConfirm={handleCreateChapter}");
    expect(src).toContain(
      'onMoveChapterPages(selectedPaths, { type: "chapter", id: chapterId })',
    );
    // 移动成功后清空选择；弹窗在无选中时关闭
    expect(src).toContain("setMoveDialogOpen(false);");
    expect(src).toContain("if (selected.size === 0) setMoveDialogOpen(false);");
    // 选择为空时按钮禁用并说明原因
    expect(src).toContain('t("请先选择页面")');
    expect(src).toContain('t("没有可移动的话")');
  });

  it("英文界面新增文案已本地化", () => {
    setLanguagePref("en");
    expect(translate("移动到话…")).toBe("Move to chapter…");
    expect(translate("新建话…")).toBe("New chapter…");
    expect(translate("请先选择页面")).toBe("Please select pages first");
    expect(translate("没有可移动的话")).toBe(
      "No chapter available to move to",
    );
    expect(translate("把已选页面移入其他话")).toBe(
      "Move the selected pages into another chapter",
    );
    const html = render("chapters");
    const text = html
      .replaceAll("测试漫画", "")
      .replaceAll("第一话", "")
      .replaceAll("第二话", "")
      .replaceAll("001.jpg", "")
      .replaceAll("002.jpg", "");
    expect(text).not.toMatch(/[\u4e00-\u9fff]/);
  });
});
