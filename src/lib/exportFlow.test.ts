import { describe, expect, it } from "vitest";

const appSource =
  Object.values(
    import.meta.glob("../App.tsx", {
      query: "?raw",
      import: "default",
      eager: true,
    }) as Record<string, string>,
  )[0] ?? "";
const chapterSource =
  Object.values(
    import.meta.glob("../components/ChapterView.tsx", {
      query: "?raw",
      import: "default",
      eager: true,
    }) as Record<string, string>,
  )[0] ?? "";
const drawerSource =
  Object.values(
    import.meta.glob("../components/SettingsDrawer.tsx", {
      query: "?raw",
      import: "default",
      eager: true,
    }) as Record<string, string>,
  )[0] ?? "";

describe("导出流程：不带书名开关常驻入口与确认弹窗接入", () => {
  it("App：切换开关持久化并 toast 告知当前命名规则", () => {
    expect(appSource).toContain("const setChapterNoBookPrefixWithNotice = useCallback(");
    expect(appSource).toContain("setChapterNoBookPrefix(next);");
    expect(appSource).toContain(
      't("已开启「文件名不带书名」：分话导出为「话名.cbz」，包内标题只保留话名")',
    );
    expect(appSource).toContain(
      't("已关闭「文件名不带书名」：分话导出恢复为「书名-话名.cbz」")',
    );
    expect(appSource).toContain(
      "setChapterNoBookPrefixWithNotice(chapterNoBookPrefix !== true)",
    );
  });

  it("App：导出本话先弹确认弹窗，确认后才打开系统保存框", () => {
    expect(appSource).toContain(
      '| { kind: "chapter"; chapterId: string }',
    );
    // 点击「导出本话」只打开确认弹窗，不再直接调用保存/打包
    expect(appSource).toContain("setExportDialog({ kind: \"chapter\", chapterId: id });");
    expect(appSource).toContain("void exportChapterTask(task, chapter);");
    expect(appSource).toContain('"将导出「{{chapter}}」（共 {{pages}} 页）。"');
    expect(appSource).toContain(
      '"仅导出这一话的页面；其他话与未分组页不会包含在内。之后仍可用底部「整本打包」导出全部页面。"',
    );
    expect(appSource).toContain("{exportDialog?.kind === \"chapter\" && activeTask && chapterExportInfo && (");
    // 新建话时勾选「立即导出」也改为先弹确认弹窗
    expect(appSource).toContain("setExportDialog({ kind: \"chapter\", chapterId: saved.id });");
  });

  it("App：导出全部话无论有无未分组页都先弹确认弹窗", () => {
    expect(appSource).toContain("setExportDialog({ kind: \"current\" });");
    expect(appSource).not.toContain(
      "if (plan.unassignedPages > 0) {\n      setExportDialog({ kind: \"current\" });",
    );
    expect(appSource).toContain(
      '"「{{title}}」已分 {{chapters}} 话，将按话分别导出（共 {{pages}} 页）。"',
    );
    expect(appSource).toContain(
      '? t("仅导出分话")\n              : t("导出全部话")',
    );
  });

  it("App：分话/单话/批量三个确认弹窗都提供不带书名勾选项与实时文件名预览", () => {
    const toggleWiring = appSource.match(
      /onToggleNoBookPrefix=\{setChapterNoBookPrefixWithNotice\}/g,
    );
    expect(toggleWiring?.length).toBe(3);
    expect(appSource).toContain("filenamePreview={currentFilenamePreview}");
    expect(appSource).toContain("extraPreview={currentExtraPreview}");
    expect(appSource).toContain("filenamePreview={chapterExportInfo.filename}");
    expect(appSource).toContain("filenamePreview={batchExportInfo.filenamePreview}");
    expect(appSource).toContain("chapterFileStem(");
    expect(appSource).toContain("unassignedFileStem(activeTask.title, !chapterNoBookPrefix)");
  });

  it("App：底部导出区旁的常驻开关与文案", () => {
    expect(appSource).toContain("onClick={toggleChapterNoBookPrefix}");
    expect(appSource).toContain("aria-pressed={chapterNoBookPrefix}");
    expect(appSource).toContain('t("按话分别导出为 CBZ（导出前确认文件名与未分组页）")');
  });

  it("ChapterView：话头部「导出本话」旁有同一全局开关", () => {
    expect(chapterSource).toContain("onToggleNoBookPrefix: () => void;");
    expect(chapterSource).toContain("onToggleNoBookPrefix={onToggleChapterNoBookPrefix}");
    expect(chapterSource).toContain("onClick={onToggleNoBookPrefix}");
    expect(chapterSource).toContain("cg-no-book-btn${noBookPrefix ? \" active\" : \"\"}");
    expect(chapterSource).toContain("aria-pressed={noBookPrefix}");
    expect(chapterSource).toContain('{t("文件名不带书名")}');
  });

  it("SettingsDrawer：打包信息抽屉「导出全部话」旁有同一全局开关", () => {
    expect(drawerSource).toContain("onToggleChapterNoBookPrefix: () => void;");
    expect(drawerSource).toContain("onClick={onToggleChapterNoBookPrefix}");
    expect(drawerSource).toContain("aria-pressed={chapterNoBookPrefix}");
    expect(drawerSource).toContain('{t("文件名不带书名")}');
    expect(drawerSource).toContain(
      't("按话分别导出为 CBZ（导出前确认文件名与未分组页）")',
    );
  });
});
