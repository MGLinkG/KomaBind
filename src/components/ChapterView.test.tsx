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
    chapterNoBookPrefix?: boolean;
  } = {},
): string {
  return renderToStaticMarkup(
    <ChapterView
      task={task}
      busy={false}
      selectMode={opts.selectMode ?? false}
      selectedPaths={opts.selectedPaths ?? new Set()}
      zoom={opts.zoom}
      chapterNoBookPrefix={opts.chapterNoBookPrefix ?? false}
      onToggleChapterNoBookPrefix={noop}
      onSelectionChange={noop}
      onExitSelectMode={noop}
      onMovePages={noop}
      onReorderPages={noop}
      onReorderChapters={noop}
      onSortChaptersByName={noop}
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

  it("点击搜索框不会误关「添加到话」子菜单：忽略焦点滚动与瞬时失焦，指针离开延迟收起", () => {
    const src = Object.values(chapterViewSource)[0] ?? "";
    // 菜单内按下后的短时间滚动视为 WebView 为露显光标触发的滚动定位，不收起菜单
    expect(src).toContain("menuPointerDownAtRef.current = performance.now()");
    expect(src).toContain(
      "performance.now() - menuPointerDownAtRef.current < 500",
    );
    // window blur 延迟确认文档确实失焦才收起（输入法/聚焦输入框可能派发瞬时 blur）
    expect(src).toContain("document.hasFocus()");
    expect(src).toContain('window.addEventListener("blur", onWindowBlur)');
    // 指针离开子菜单宿主延迟收起：聚焦搜索框时保持展开，重新进入则取消
    expect(src).toContain("onPointerEnter={cancelSubmenuClose}");
    expect(src).toContain("onPointerLeave={scheduleCloseSubmenu}");
    expect(src).toContain(
      "submenuRef.current?.contains(document.activeElement)",
    );
    expect(src).not.toContain("onPointerLeave={closeSubmenu}");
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
    expect(src).toContain("submenuSearchRef.current?.focus()");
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
      'title="001.jpg（单击勾选/取消，Ctrl/⌘ 单选，Shift 连选；双击查看大图，拖动可移动）"',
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
      'title="001.jpg（已选中；单击取消选择，拖动可移动）"',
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

  it("源码接入：单击切换 / Ctrl/⌘ 单选 / Shift 连选纯函数、按话全选、空白/Esc 清空、拖动已选页与滚轮缩放", () => {
    const src = Object.values(chapterViewSource)[0] ?? "";
    expect(src).toContain(
      "onSelect(page.path, e.shiftKey, e.ctrlKey || e.metaKey)",
    );
    expect(src).toContain("const handleThumbSelect = useCallback(");
    expect(src).toContain("nextChapterSelection({");
    expect(src).toContain("toggleChapterGroupSelection(selectedPaths, paths, shouldSelect)");
    expect(src).toContain('t("全选本话")');
    expect(src).toContain('t("取消本话")');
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

  it("选择态下话头部显示「全选本话 / 取消本话」，非选择态隐藏", () => {
    const task = makeTask([
      { id: "ch_1", name: "第一话", paths: ["/comic/001.jpg", "/comic/002.jpg"] },
    ]);
    const idle = render(task);
    expect(idle).not.toContain("全选本话");
    expect(idle).not.toContain("取消本话");

    const partial = render(task, {
      selectMode: true,
      selectedPaths: new Set(["/comic/003.jpg"]),
    });
    expect(partial).toContain('title="勾选本话全部 2 页"');
    expect(partial).toContain(">全选本话</button>");

    const all = render(task, {
      selectMode: true,
      selectedPaths: new Set(["/comic/001.jpg", "/comic/002.jpg"]),
    });
    expect(all).toContain('title="取消本话已选 2 页"');
    expect(all).toContain(">取消本话</button>");
  });

  it("英文界面新增文案已本地化", () => {
    setLanguagePref("en");
    expect(
      translate("单击勾选/取消 · Ctrl/⌘ 单选 · Shift 连选 · 拖动已选页移动"),
    ).toBe(
      "Click to toggle · Ctrl/⌘ to select only · Shift for range · Drag selected pages to move",
    );
    expect(
      translate("{{name}}（单击勾选/取消，Ctrl/⌘ 单选，Shift 连选；双击查看大图，拖动可移动）", {
        name: "001.jpg",
      }),
    ).toBe(
      "001.jpg (click to toggle, Ctrl/⌘ to select only, Shift for range; double-click to view, drag to move)",
    );
    expect(
      translate("{{name}}（已选中；单击取消选择，拖动可移动）", {
        name: "001.jpg",
      }),
    ).toBe("001.jpg (selected; click to deselect, drag to move)");
    expect(translate("反选")).toBe("Invert selection");
    expect(translate("全选本话")).toBe("Select chapter");
    expect(translate("取消本话")).toBe("Deselect chapter");
    const html = render(chapterTask(), {
      selectMode: true,
      selectedPaths: new Set(["/comic/001.jpg"]),
    });
    const text = html
      .replaceAll("测试漫画", "")
      .replaceAll("第一话", "")
      .replaceAll("001.jpg", "");
    expect(text).not.toMatch(/[\u4e00-\u9fff]/);
  });
});

describe("分话视图：按名称整理话顺序", () => {
  beforeEach(() => {
    setLanguagePref("zh");
  });

  it("工具条「按名称排序」按钮：少于 2 话禁用并提示原因，2 话以上默认按正序整理", () => {
    const none = render(makeTask());
    expect(none).toContain('title="至少需要 2 个话才能按名称排序"');
    expect(none).toMatch(
      /<button[^>]*disabled=""[^>]*title="至少需要 2 个话才能按名称排序"[^>]*>按名称排序<span class="cv-sort-dir"[^>]*>↑<\/span><\/button>/,
    );
    const two = render(
      makeTask([
        { id: "c1", name: "女仆", paths: ["/comic/001.jpg"] },
        { id: "c2", name: "第二话", paths: ["/comic/002.jpg"] },
      ]),
    );
    expect(two).toContain(
      'title="按话名自然正序整理（数字按大小、忽略大小写）；再次点击切换倒序"',
    );
    expect(two).not.toMatch(
      /<button[^>]*disabled=""[^>]*title="按话名自然正序整理[^"]*"/,
    );
    expect(two).toContain('>按名称排序<span class="cv-sort-dir" aria-hidden="true">↑</span>');
    // 选择模式下隐藏工具条按钮（沿用 cv-actions 不渲染的逻辑）
    const selecting = render(
      makeTask([
        { id: "c1", name: "女仆", paths: ["/comic/001.jpg"] },
        { id: "c2", name: "第二话", paths: ["/comic/002.jpg"] },
      ]),
      { selectMode: true, selectedPaths: new Set(["/comic/001.jpg"]) },
    );
    expect(selecting).not.toContain("按名称排序");
  });

  it("工具条按钮接入排序回调，首次正序、再次点击切换倒序", () => {
    const src = Object.values(chapterViewSource)[0] ?? "";
    expect(src).toContain("onSortChaptersByName: (dir: \"asc\" | \"desc\") => void");
    expect(src).toContain("onSortChaptersByName(chapterSortDir)");
    expect(src).toContain(
      'setChapterSortDir(chapterSortDir === "asc" ? "desc" : "asc")',
    );
    expect(src).toContain('t("按名称排序")');
    expect(src).toContain(
      't("按话名自然正序整理（数字按大小、忽略大小写）；再次点击切换倒序")',
    );
    expect(src).toContain('t("按话名自然倒序整理；再次点击切换正序")');
    expect(src).toMatch(/disabled=\{busy \|\| chapters\.length < 2\}/);
    // 切换任务时方向重置为正序
    expect(src).toMatch(
      /useEffect\(\(\) => \{\s*setChapterSortDir\("asc"\);\s*\}, \[task\.id\]\);/,
    );
  });

  it("英文界面话名排序文案已本地化", () => {
    setLanguagePref("en");
    expect(translate("按名称排序")).toBe("Sort by name");
    expect(translate("至少需要 2 个话才能按名称排序")).toBe(
      "At least 2 chapters are needed to sort by name",
    );
    expect(translate("已按名称整理 {{n}} 话", { n: 3 })).toBe(
      "Sorted 3 chapters by name",
    );
    expect(
      translate("已按名称整理 {{n}} 话，并自动重命名 {{m}} 个默认话", {
        n: 3,
        m: 1,
      }),
    ).toBe("Sorted 3 chapters by name and auto-renamed 1 default chapter(s)");
  });
});

describe("分话视图：话收起/展开与文件名不带书名", () => {
  beforeEach(() => {
    setLanguagePref("zh");
  });

  it("每个话头部带折叠按钮，工具条提供全部收起/展开", () => {
    const html = render(
      makeTask([
        { id: "ch1", name: "第一话", paths: ["/comic/001.jpg"] },
        { id: "ch2", name: "第二话", paths: ["/comic/002.jpg"] },
      ]),
    );
    expect(html).toContain('class="cg-collapse"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('title="收起话内容"');
    expect(html).toContain('aria-label="收起话内容"');
    expect(html).toContain(">全部收起</button>");
    expect(html).not.toContain(">全部展开</button>");
    // 展开态仍渲染缩略图区
    expect(html).toContain('class="cg-thumbs"');
  });

  it("切换分话工具条「文件名不带书名」开关：提示、激活态与导出按钮标题同步", () => {
    const chapters: Chapter[] = [
      { id: "ch1", name: "第一话", paths: ["/comic/001.jpg"] },
    ];
    const withPrefix = render(makeTask(chapters));
    expect(withPrefix).toContain(">文件名不带书名</button>");
    expect(withPrefix).toContain('aria-pressed="false"');
    expect(withPrefix).toContain('title="导出为「测试漫画-第一话.cbz」"');

    const noPrefix = render(makeTask(chapters), { chapterNoBookPrefix: true });
    expect(noPrefix).toContain('aria-pressed="true"');
    expect(noPrefix).toMatch(/cv-no-book-btn active/);
    expect(noPrefix).toContain('title="导出为「第一话.cbz」"');
    expect(noPrefix).not.toContain("测试漫画-第一话.cbz");

    // 无分话时的空状态说明也随开关切换
    const emptyDefault = render(makeTask());
    expect(emptyDefault).toContain(
      "每话导出为「书名-话名.cbz」；未分组的页面可用底部「打包当前为 CBZ」整本导出。",
    );
    const emptyNoPrefix = render(makeTask(), { chapterNoBookPrefix: true });
    expect(emptyNoPrefix).toContain(
      "每话导出为「话名.cbz」（不带书名前缀）；未分组的页面可用底部「打包当前为 CBZ」整本导出。",
    );
  });

  it("源码接入：收起状态、全部收起/展开、按任务重置与头部已选计数", () => {
    const src = Object.values(chapterViewSource)[0] ?? "";
    expect(src).toContain("const [collapsedChapters, setCollapsedChapters]");
    expect(src).toContain("collapsed={collapsedChapters.has(chapter.id)}");
    expect(src).toContain("onToggleCollapsed={() => toggleChapterCollapsed(chapter.id)}");
    expect(src).toContain(
      "const toggleAllCollapsed = () => applyAllCollapsed(!allCollapsed);",
    );
    expect(src).toContain("allCollapsed ? t(\"全部展开\") : t(\"全部收起\")");
    expect(src).toContain("{collapsed ? null : groupPages.length === 0 ? (");
    expect(src).toContain("collapsed && selectedInGroup > 0 && (");
    expect(src).toContain("t(\"已选 {{n}} 页\", { n: selectedInGroup })");
    // 收起状态仅按当前任务保留，切换任务重置
    expect(src).toMatch(/setCollapsedChapters\(new Set\(\)\);\s*\}, \[task\.id\]\);/);
    // 收起后仍保留话分组节点（可接收拖拽移入）
    expect(src).toContain("data-chapter-id={chapter.id}");
  });

  it("源码接入：话头部与空白右键菜单均提供「全部收起 / 全部展开」并共用禁用态", () => {
    const src = Object.values(chapterViewSource)[0] ?? "";
    expect(src).toContain(
      "chapterCollapseAvailability(chapters, collapsedChapters)",
    );
    expect(src).toContain("const collapseMenuItems = (");
    expect(src).toContain("disabled={busy || selecting || !canCollapseAll}");
    expect(src).toContain("disabled={busy || selecting || !canExpandAll}");
    expect(src).toContain("applyAllCollapsed(true)");
    expect(src).toContain("applyAllCollapsed(false)");
    expect(src).toContain('title={t("收起全部话的缩略图，只保留话头部")}');
    expect(src).toContain('title={t("展开全部话的缩略图")}');
    // 话操作菜单与空白菜单两处均挂载共享选项
    expect(src.match(/\{collapseMenuItems\}/g)?.length).toBe(2);
    expect(src).toContain("const CONTEXT_MENU_HEIGHT_CHAPTER = 280;");
    expect(src).toContain("const CONTEXT_MENU_HEIGHT_BLANK = 140;");
  });

  it("话头部「导出本话」旁也提供「文件名不带书名」开关并同步激活态", () => {
    const chapters: Chapter[] = [
      { id: "ch1", name: "第一话", paths: ["/comic/001.jpg"] },
      { id: "ch2", name: "第二话", paths: ["/comic/002.jpg"] },
    ];
    const off = render(makeTask(chapters));
    // 工具条 1 个 + 每话头部各 1 个
    expect((off.match(/>文件名不带书名<\/button>/g) ?? []).length).toBe(3);
    expect((off.match(/aria-pressed="false"/g) ?? []).length).toBe(3);
    expect(off).toContain("cv-no-book-btn cg-no-book-btn");
    expect(off).toContain('title="导出为「测试漫画-第一话.cbz」"');

    const on = render(makeTask(chapters), { chapterNoBookPrefix: true });
    // 话头部开关同步高亮激活态
    expect((on.match(/cv-no-book-btn cg-no-book-btn active/g) ?? []).length).toBe(2);
    // 工具条开关同样保持激活
    expect((on.match(/class="[^"]*cv-no-book-btn active"/g) ?? []).length).toBe(1);
    expect((on.match(/aria-pressed="true"/g) ?? []).length).toBe(3);
    expect(on).toContain('title="导出为「第一话.cbz」"');
  });

  it("源码接入：分话工具条开关与导出标题去前缀", () => {
    const src = Object.values(chapterViewSource)[0] ?? "";
    expect(src).toContain('aria-pressed={chapterNoBookPrefix}');
    expect(src).toContain("onClick={onToggleChapterNoBookPrefix}");
    expect(src).toContain("noBookPrefix ? displayName : `${task.title}-${displayName}`");
    expect(src).toContain("每话导出为「书名-话名.cbz」");
    expect(src).toContain("每话导出为「话名.cbz」（不带书名前缀）");
    // 话头部常驻开关共用同一全局状态与回调
    expect(src).toContain("onToggleNoBookPrefix={onToggleChapterNoBookPrefix}");
    expect(src).toContain("onClick={onToggleNoBookPrefix}");
    expect(src).toContain('aria-pressed={noBookPrefix}');
    expect(src).toContain("cv-no-book-btn cg-no-book-btn");
  });

  it("英文界面：收起与不带书名文案已本地化且无中文残留", () => {
    setLanguagePref("en");
    const html = render(
      makeTask([{ id: "ch1", name: "ChapOne", paths: ["/comic/001.jpg"] }]),
      { chapterNoBookPrefix: true },
    );
    expect(html).toContain("Collapse chapter content");
    expect(html).toContain("Collapse all");
    expect(html).toContain("Omit book title in file name");
    expect(html).toContain("Export as &quot;ChapOne.cbz&quot;");
    const text = html.replaceAll("ChapOne", "").replaceAll("001.jpg", "");
    expect(text).not.toMatch(/[\u4e00-\u9fff]/);
    expect(translate("全部收起")).toBe("Collapse all");
    expect(translate("全部展开")).toBe("Expand all");
    expect(translate("收起全部话的缩略图，只保留话头部")).toBe(
      "Collapse thumbnails of all chapters, keeping only chapter headers",
    );
    expect(translate("展开话内容")).toBe("Expand chapter content");
    expect(translate("文件名不带书名")).toBe("Omit book title in file name");
    expect(translate("话名（导出文件为「话名.cbz」）")).toBe(
      'Chapter name (exported file is "ChapterName.cbz")',
    );
  });
});
