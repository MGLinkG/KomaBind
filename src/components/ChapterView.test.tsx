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

function render(
  task: ComicTask,
  opts: {
    selectMode?: boolean;
    selectedPaths?: Set<string>;
    zoom?: number;
  } = {},
): string {
  return renderToStaticMarkup(
    <ChapterView
      task={task}
      busy={false}
      selectMode={opts.selectMode ?? false}
      selectedPaths={opts.selectedPaths ?? new Set()}
      zoom={opts.zoom}
      onSelectionChange={noop}
      onExitSelectMode={noop}
      onMovePages={noop}
      onReorderPages={noop}
      onReorderChapters={noop}
      onSetChapterNumbering={noop}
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
      onMergeChapters={noop}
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

  it("右键菜单滚动收起会忽略菜单内部滚动，避免「添加到话」子菜单滚动时消失", () => {
    const src = Object.values(chapterViewSource)[0] ?? "";
    expect(src).toContain("shouldDismissMenuOnScroll(e.target)");
    expect(src).toContain('window.addEventListener("scroll", onScroll, true)');
    expect(src).toContain('window.removeEventListener("scroll", onScroll, true)');
    expect(src).not.toContain('window.addEventListener("scroll", onDismiss, true)');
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
    expect(translate("搜索话")).toBe("Search chapters");
    expect(translate("搜索话…")).toBe("Search chapters…");
    expect(translate("清除搜索")).toBe("Clear search");
    expect(translate("没有匹配的话")).toBe("No matching chapters");
  });

  it("「添加到话」子菜单顶部带搜索框：实时筛选、空结果提示、自动聚焦与键盘选择", () => {
    const src = Object.values(chapterViewSource)[0] ?? "";
    expect(src).toContain("filterChapterTargets(menuTargetOptions, submenuQuery");
    expect(src).toContain('role="searchbox"');
    expect(src).toContain('aria-label={t("搜索话")}');
    expect(src).toContain('placeholder={t("搜索话…")}');
    expect(src).toContain('t("没有匹配的话")');
    expect(src).toContain('className="ctx-submenu-search"');
    expect(src).toContain('className="ctx-submenu-list"');
    // 打开子菜单自动聚焦搜索框，输入即筛选
    expect(src).toContain("submenuOpen) submenuSearchRef.current?.focus()");
    expect(src).toContain("handleSubmenuSearchKeyDown");
    // 输入法组词回车不触发选中；空结果时仍可关闭/清除
    expect(src).toContain("e.nativeEvent.isComposing");
    expect(src).toContain('t("清除搜索")');
    // 子菜单项方向键与筛选后的列表保持一致
    expect(src).toContain(
      ".ctx-submenu-list > [role='menuitem']:not(:disabled)",
    );
    // 关闭子菜单/菜单与重新打开时清空搜索关键字
    expect(src).toMatch(/const closeMenu = useCallback\(\(\) => \{[\s\S]*?setSubmenuQuery\(""\)/);
    expect(src).toMatch(/const closeSubmenu = useCallback\(\(\) => \{[\s\S]*?setSubmenuQuery\(""\)/);
  });
});

describe("分话视图：话排序与右键统一批量范围", () => {
  beforeEach(() => {
    setLanguagePref("zh");
  });

  const sortedTask = () =>
    makeTask([
      { id: "ch_1", name: "第一话", paths: ["/comic/001.jpg"], autoName: true },
      { id: "ch_2", name: "第二话", paths: ["/comic/002.jpg"], autoName: true },
    ]);

  it("每个话分组带 data-chapter-id 与拖拽手柄，非选择模式下可拖动排序", () => {
    const html = render(sortedTask());
    expect(html).toMatch(/<section[^>]*data-chapter-id="ch_1"/);
    expect(html).toMatch(/<section[^>]*data-chapter-id="ch_2"/);
    const handles = html.match(/<button[^>]*class="cg-drag-handle"[^>]*>/g) ?? [];
    expect(handles).toHaveLength(2);
    expect(handles[0]).toContain('title="拖动调整话顺序"');
    expect(handles[0]).toContain('aria-label="拖动调整话顺序：第一话"');
    expect(handles[0]).not.toMatch(/\sdisabled=""/);
  });

  it("选择模式或只有一个话时禁用手柄；未分组不参与排序（无 data-chapter-id）", () => {
    const single = render(
      makeTask([{ id: "ch_1", name: "第一话", paths: [], autoName: true }]),
    );
    const singleHandle =
      single.match(/<button[^>]*class="cg-drag-handle"[^>]*>/)?.[0] ?? "";
    expect(singleHandle).toMatch(/\sdisabled=""/);

    const selecting = render(sortedTask(), {
      selectMode: true,
      selectedPaths: new Set(["/comic/001.jpg"]),
    });
    const selectingHandles =
      selecting.match(/<button[^>]*class="cg-drag-handle"[^>]*>/g) ?? [];
    expect(selectingHandles).toHaveLength(2);
    for (const h of selectingHandles) expect(h).toMatch(/\sdisabled=""/);
    // 未分组区域不带 data-chapter-id
    expect(selecting).not.toMatch(/data-chapter-id="unassigned"/);
  });

  it("源码接入：话排序 SortableContext、拖拽类型隔离、右键上移/下移与批量范围提示", () => {
    const src = Object.values(chapterViewSource)[0] ?? "";
    expect(src).toContain("verticalListSortingStrategy");
    expect(src).toContain("CHAPTER_SORT_PREFIX");
    expect(src).toContain("chapterSortId(chapter.id)");
    expect(src).toMatch(/StartsWith\(CHAPTER_SORT_PREFIX\)|startsWith\(CHAPTER_SORT_PREFIX\)/);
    expect(src).toContain("disabled: sortDisabled");
    expect(src).toContain("data-chapter-id={chapter.id}");
    expect(src).toContain("data-chapter-id");
    // 话头部右键菜单：上移/下移
    expect(src).toContain("handleMoveChapter(menuChapter.id, -1)");
    expect(src).toContain("handleMoveChapter(menuChapter.id, 1)");
    expect(src).toContain('t("上移")');
    expect(src).toContain('t("下移")');
    // 批量范围提示（已选 N 页）
    expect(src).toContain('t("已选 {{n}} 页", { n: menuPaths.length })');
    // 选择模式右键空白/头部也解析为批量菜单目标
    expect(src).toContain("const menuFromSelection =");
    expect(src).toContain("selecting && selectedPaths.size > 0 && menuPaths.length > 0");
    expect(src).toContain("resolveContextPaths(\n            menu.pagePath,");
    // 双击话名进入改名（选择模式/忙碌时忽略）
    expect(src).toMatch(
      /className="cg-name"[\s\S]*onDoubleClick=\{\(e\) => \{[\s\S]*?if \(actionsDisabled\) return;[\s\S]*?startRename\(\);/,
    );
  });

  it("英文界面新增文案已本地化", () => {
    setLanguagePref("en");
    expect(translate("话操作")).toBe("Chapter options");
    expect(translate("拖动调整话顺序")).toBe("Drag to reorder chapters");
    expect(translate("拖动调整话顺序：{{name}}", { name: "Ch 1" })).toBe(
      "Drag to reorder chapter: Ch 1",
    );
    expect(translate("已调整话顺序")).toBe("Chapter order updated");
    expect(
      translate("已调整话顺序，并自动重命名 {{n}} 个默认话", { n: 2 }),
    ).toBe("Chapter order updated and 2 default chapter name(s) auto-renamed");
    expect(translate("添加序号前缀")).toBe("Add number prefixes");
    expect(translate("移除序号前缀")).toBe("Remove number prefixes");
    expect(translate("已移除 {{n}} 个话的序号前缀", { n: 2 })).toBe(
      "Removed number prefixes from 2 chapters",
    );
    expect(translate("已按排序为 {{n}} 个话添加序号前缀", { n: 3 })).toBe(
      "Added number prefixes to 3 chapters in the current order",
    );
  });
});

describe("分话视图：序号前缀展示与入口", () => {
  beforeEach(() => {
    setLanguagePref("zh");
  });

  const numberedTask = () =>
    makeTask([
      { id: "c1", name: "女仆", paths: ["/comic/001.jpg"], numbered: true },
      { id: "c2", name: "第二话", paths: ["/comic/002.jpg"], autoName: true, numbered: true },
      { id: "c3", name: "空话", paths: [], numbered: true },
    ]);

  it("启用后工具条显示移除按钮，话名按当前顺序显示「1. 原名」", () => {
    const html = render(numberedTask());
    expect(html).toContain("移除序号前缀");
    expect(html).not.toContain(">添加序号前缀<");
    expect(html).toContain("1. 女仆");
    expect(html).toContain("2. 第二话");
    expect(html).toContain("3. 空话");
    expect(html).toContain('title="1. 女仆"');
    expect(html).toContain("话：1. 女仆");
    // 重命名编辑框仍使用原名
    expect(html).not.toContain("1. 空话");
  });

  it("未启用时工具条显示添加按钮，话名保持原名", () => {
    const html = render(
      makeTask([
        { id: "c1", name: "女仆", paths: ["/comic/001.jpg"] },
        { id: "c2", name: "第二话", paths: ["/comic/002.jpg"] },
      ]),
    );
    expect(html).toContain("添加序号前缀");
    expect(html).not.toContain("移除序号前缀");
    expect(html).not.toContain("1. 女仆");
    expect(html).toContain("女仆");
  });

  it("无分话时禁用序号前缀按钮；选择模式下不显示工具条按钮", () => {
    const empty = render(makeTask());
    expect(empty).toMatch(
      /<button[^>]*disabled=""[^>]*title="按当前排序为全部话添加[^"]*"[^>]*>添加序号前缀<\/button>/,
    );
    const selecting = render(numberedTask(), {
      selectMode: true,
      selectedPaths: new Set(["/comic/001.jpg"]),
    });
    expect(selecting).not.toContain("移除序号前缀");
  });

  it("工具条与话头部右键菜单均接入全部话添加/移除序号前缀", () => {
    const src = Object.values(chapterViewSource)[0] ?? "";
    expect(src).toContain("hasChapterNumbering(chapters)");
    expect(src).toContain("onSetChapterNumbering(!numberingEnabled)");
    expect(src).toContain(
      '{numberingEnabled ? t("移除序号前缀") : t("添加序号前缀")}',
    );
    expect(src).toContain('t("移除全部话的序号前缀，原话名不变")');
    expect(src).toContain(
      't("按当前排序为全部话添加「1. 原名」前缀，原话名不变")',
    );
    // 话名展示统一使用带前缀展示名
    expect(src).toContain("displayName={chapterDisplayName(chapters, chapter)}");
    expect(src).toContain("name={chapterDisplayName(chapters, draggingChapter)}");
  });
});

describe("分话视图：直接选择图片与操作条联动的视图渲染", () => {
  beforeEach(() => {
    setLanguagePref("zh");
  });

  const chapterTask = () =>
    makeTask([{ id: "ch_1", name: "第一话", paths: ["/comic/001.jpg"] }]);

  it("非选择模式下缩略图也可直接点击选择，带勾选框与操作按钮，title 提示多选方式", () => {
    const html = render(chapterTask());
    expect(html).toContain("cg-thumb selectable");
    expect(html).toContain("cg-check");
    expect(html).toContain(
      'title="001.jpg（点击选择，Ctrl/⌘ 多选，Shift 连选；双击查看大图，拖动可移动）"',
    );
    // 悬停重命名/删除按钮仍保留
    expect(html).toContain('aria-label="重命名第 1 页：001.jpg"');
    expect(html).toContain('aria-label="删除第 1 页：001.jpg"');
  });

  it("已有选中页时（无需选择模式）标记 selected、显示勾选并隐藏视图头部操作按钮", () => {
    const html = render(chapterTask(), {
      selectedPaths: new Set(["/comic/001.jpg"]),
    });
    expect(html).toMatch(/class="cg-thumb selectable selected selection-active/);
    expect(html).toContain(
      'title="001.jpg（已选中；Ctrl/⌘ 点击取消选择，拖动可移动）"',
    );
    expect(html).toContain("✓");
    // 选中后顶部由操作条接管，分话视图头部按钮隐藏
    expect(html).not.toContain("添加序号前缀");
    expect(html).not.toMatch(/<button[^>]*>导出全部话<\/button>/);
  });

  it("缩放档位通过 CSS 变量注入：网格列宽、字号与操作按钮按倍率等比缩放", () => {
    const base = render(chapterTask());
    expect(base).toContain("--cg-col-min:96px");
    expect(base).toContain("--cg-font:10.5px");
    expect(base).toContain("--cg-act-size:24px");

    const html = render(chapterTask(), { zoom: 1.5 });
    expect(html).toContain("--cg-col-min:144px");
    expect(html).toContain("--cg-font:15.75px");
    expect(html).toContain("--cg-act-size:36px");
  });

  it("源码接入：直接选择、Ctrl/⌘ 切换、Shift 连选、空白/Esc 清空、拖动已选页与滚轮缩放", () => {
    const src = Object.values(chapterViewSource)[0] ?? "";
    expect(src).toContain(
      "onSelect(page.path, e.shiftKey, e.ctrlKey || e.metaKey)",
    );
    expect(src).toContain("const handleThumbSelect = useCallback(");
    expect(src).toContain("else if (toggleKey)");
    expect(src).toContain("next.clear();");
    expect(src).toContain("shiftKey && anchorRef.current !== null");
    // 不再要求先进入选择模式即可点击选择
    expect(src).not.toContain("if (!selectMode) return;");
    // 空白点击清空
    expect(src).toContain("const handleBodyClick =");
    expect(src).toContain("onSelectionChange(new Set());");
    expect(src).toContain("onClick={handleBodyClick}");
    // Esc 清空（弹窗 / 查看器 / 右键菜单打开时跳过）
    expect(src).toContain(
      'document.querySelector(".modal-overlay, .viewer-overlay, .ctx-menu")',
    );
    // 拖动已选页整组移动
    expect(src).toContain("const fromSelection = selectedPaths.has(path);");
    // Ctrl/⌘ + 滚轮缩放
    expect(src).toContain('el.addEventListener("wheel", onWheel, { passive: false })');
    expect(src).toContain("if (!e.ctrlKey && !e.metaKey) return;");
    expect(src).toContain("zoomStepRef.current(dir);");
    expect(src).toContain("--cg-col-min");
  });

  it("英文界面新增文案已本地化", () => {
    setLanguagePref("en");
    expect(
      translate("单击选择 · Ctrl/⌘ 多选 · Shift 连选 · 拖动已选页移动"),
    ).toContain("Click to select");
    expect(
      translate("{{name}}（点击选择，Ctrl/⌘ 多选，Shift 连选；双击查看大图，拖动可移动）", {
        name: "001.jpg",
      }),
    ).toBe(
      "001.jpg (click to select, Ctrl/⌘ to multi-select, Shift for range; double-click to view, drag to move)",
    );
    expect(
      translate("{{name}}（已选中；Ctrl/⌘ 点击取消选择，拖动可移动）", {
        name: "001.jpg",
      }),
    ).toBe("001.jpg (selected; Ctrl/⌘ click to deselect, drag to move)");
    const html = render(chapterTask(), {
      selectedPaths: new Set(["/comic/001.jpg"]),
    });
    const text = html
      .replaceAll("测试漫画", "")
      .replaceAll("第一话", "")
      .replaceAll("001.jpg", "");
    expect(text).not.toMatch(/[\u4e00-\u9fff]/);
  });
});
