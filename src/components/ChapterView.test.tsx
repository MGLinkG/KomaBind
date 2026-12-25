import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ChapterView, { DRAG_OVERLAY_STYLE } from "./ChapterView";
import { setLanguagePref, translate } from "@/i18n";
import type { Chapter, ComicTask } from "@/types";

const chapterViewSource = import.meta.glob("./ChapterView.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const noop = () => {};

function makeTask(chapters: Chapter[] = []): ComicTask {
  return {
    id: "t1",
    title: "测试漫画",
    author: "作者",
    series: "系列",
    volume: "1",
    readingDirection: "RightToLeft",
    pages: [
      { path: "/comic/001.jpg", filename: "001.jpg" },
      { path: "/comic/002.jpg", filename: "002.jpg" },
      { path: "/comic/003.jpg", filename: "003.jpg" },
    ],
    sourceDir: null,
    chapters,
  };
}

function render(task: ComicTask): string {
  return renderToStaticMarkup(
    <ChapterView
      task={task}
      busy={false}
      selectMode={false}
      selectedPaths={new Set()}
      onSelectionChange={noop}
      onExitSelectMode={noop}
      onMovePages={noop}
      onReorderPages={noop}
      onRemovePage={noop}
      onRenamePage={noop}
      onCropPage={noop}
      onCreateChapterFromDrag={noop}
      onCreateEmptyChapter={noop}
      pendingRenameId={null}
      onPendingRenameConsumed={noop}
      viewerScope="book"
      onRenameChapter={noop}
      onRemoveChapter={noop}
      onExportChapter={noop}
      onExportAllChapters={noop}
      onStartSelect={noop}
    />,
  );
}

describe("分话视图：空状态投放与未分组快捷新建", () => {
  beforeEach(() => {
    setLanguagePref("zh");
  });

  it("无分话时显示可投放的空状态卡片与未分组「新建话」按钮", () => {
    const html = render(makeTask());
    expect(html).toContain("还没有分话");
    expect(html).toContain("也可以把缩略图直接拖到这里新建一话。");
    expect(html).toContain("新建话");
    expect(html).toContain('title="新建空话并进入改名，随后可把页面拖进去"');
    // 右键菜单默认不渲染
    expect(html).not.toContain("ctx-menu");
    // 没有可导出的话时，导出全部话按钮禁用
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>导出全部话<\/button>/);
  });

  it("仅有空话时允许新建与改名，但不启用按话导出", () => {
    const html = render(makeTask([{ id: "ch_e", name: "第一话", paths: [] }]));
    expect(html).toContain("这一话没有页面");
    expect(html).toContain("共 1 话 · 0 页已分话");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>导出全部话<\/button>/);
  });

  it("有可用话时导出全部话按钮可用", () => {
    const html = render(
      makeTask([{ id: "ch_1", name: "第一话", paths: ["/comic/001.jpg"] }]),
    );
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>导出全部话<\/button>/);
  });

  it("英文界面无中文残留", () => {
    setLanguagePref("en");
    const html = render(makeTask());
    expect(html).toContain("No chapters yet");
    expect(html).toContain("New chapter");
    expect(html).toContain("You can also drag a thumbnail right here to create a chapter.");
    expect(html).not.toMatch(/[\u4e00-\u9fff]/);
  });
});

describe("分话视图：拖拽浮层不拦截滚轮", () => {
  it("DragOverlay 包装层设置 pointer-events: none，避免拖拽中滚轮无法滚动列表", () => {
    // DragOverlay 默认 fixed 定位且接收指针事件，浮层不在滚动容器内会吞掉滚轮事件
    expect(DRAG_OVERLAY_STYLE.pointerEvents).toBe("none");
    const src = Object.values(chapterViewSource)[0] ?? "";
    expect(src).toMatch(/<DragOverlay[^>]*style=\{DRAG_OVERLAY_STYLE\}/);
  });
});

describe("分话视图：右键图片添加到已有话", () => {
  beforeEach(() => {
    setLanguagePref("zh");
  });

  it("缩略图携带 data-page-path，供右键与菜单键解析目标页面", () => {
    const html = render(
      makeTask([{ id: "ch_1", name: "第一话", paths: ["/comic/001.jpg"] }]),
    );
    expect(html).toMatch(/<figure[^>]*data-page-path="\/comic\/001\.jpg"/);
    expect(html).toMatch(/<figure[^>]*data-page-path="\/comic\/002\.jpg"/);
  });

  it("菜单默认关闭，初始渲染不出现右键菜单", () => {
    const html = render(
      makeTask([{ id: "ch_1", name: "第一话", paths: ["/comic/001.jpg"] }]),
    );
    expect(html).not.toContain("ctx-menu");
    expect(html).not.toContain("添加到话");
  });

  it("列表容器统一承接右键/菜单键，图片菜单包含添加到话子菜单与批量/退出选择逻辑", () => {
    const src = Object.values(chapterViewSource)[0] ?? "";
    expect(src).toContain('from "@/lib/chapterMenu"');
    expect(src).toContain("resolveContextPaths(");
    expect(src).toContain("availableMoveTargets(");
    expect(src).toContain("hasChapterOwnership(");
    expect(src).toMatch(
      /<ChapterBodyDrop[\s\S]*?onContextMenu=\{handleContextMenu\}[\s\S]*?onKeyDown=\{handleMenuKey\}/,
    );
    expect(src).toContain('aria-haspopup="menu"');
    expect(src).toContain("onPointerEnter={openSubmenu}");
    expect(src).toContain("ctx-submenu");
    expect(src).toContain("t(\"添加到话\")");
    expect(src).toContain("t(\"移出话（变为未分组）\")");
    expect(src).toContain("t(\"没有可添加的话\")");
    // 批量操作后清空勾选；批量新建话并移入时退出选择模式，让新话自动进入话名编辑
    expect(src).toContain("if (fromSelection) onSelectionChange(new Set());");
    expect(src).toContain("onExitSelectMode();");
  });

  it("英文界面右键菜单新增文案已本地化", () => {
    setLanguagePref("en");
    expect(translate("添加到话")).toBe("Add to chapter");
    expect(translate("移出话（变为未分组）")).toBe("Remove from chapter");
    expect(translate("新建话并移入")).toBe("New chapter with this page");
    expect(translate("新建话并移入 {{n}} 页", { n: 3 })).toBe(
      "New chapter with 3 pages",
    );
    expect(translate("页面操作")).toBe("Page actions");
    expect(translate("分话操作")).toBe("Chapter actions");
    expect(translate("没有可添加的话")).toBe("No chapter to add to");
  });
});
