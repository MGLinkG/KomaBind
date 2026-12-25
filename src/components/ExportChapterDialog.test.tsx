import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps } from "react";
import ExportChapterDialog from "./ExportChapterDialog";
import { setLanguagePref, translate } from "@/i18n";

const dialogSource = import.meta.glob("./ExportChapterDialog.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const noop = () => {};

function render(
  props: Partial<ComponentProps<typeof ExportChapterDialog>> = {},
): string {
  return renderToStaticMarkup(
    <ExportChapterDialog
      title="导出全部话"
      message="「测试漫画」已分 2 话，将按话分别导出（共 3 页）。"
      hint="每话输出为「书名-话名.cbz」，包内标题同步保留书名。"
      onlyLabel="导出全部话"
      noBookPrefix={false}
      onToggleNoBookPrefix={noop}
      filenamePreview="测试漫画-第一话.cbz"
      busy={false}
      onCancel={noop}
      onConfirm={noop}
      {...props}
    />,
  );
}

describe("按话导出确认弹窗：不带书名选项与文件名预览", () => {
  beforeEach(() => {
    setLanguagePref("zh");
  });

  it("关闭状态：未勾选、说明带书名，并展示最终文件名示例", () => {
    const html = render();
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("导出全部话");
    expect(html).toContain("文件名不带书名");
    expect(html).toContain("未开启：文件名与包内标题保留书名，如「书名-话名.cbz」。");
    expect(html).toMatch(/type="checkbox"/);
    expect(html).not.toMatch(/type="checkbox"[^>]*checked/);
    expect(html).toContain("最终文件名示例");
    expect(html).toContain("测试漫画-第一话.cbz");
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("切换后立即更新；仅影响按话导出，整本打包不受影响。");
  });

  it("开启状态：勾选、说明只保留话名，并支持额外文件名示例", () => {
    const html = render({
      noBookPrefix: true,
      filenamePreview: "第一话.cbz",
      extraPreview: "未分组.cbz",
    });
    expect(html).toMatch(/type="checkbox"[^>]*checked/);
    expect(html).toContain("已开启：文件名与包内标题只保留话名，如「话名.cbz」。");
    expect(html).toContain("第一话.cbz");
    expect(html).toContain("未分组.cbz");
    expect(html).not.toContain("测试漫画-第一话.cbz");
  });

  it("分话模式传 includeLabel 时显示未分组另存按钮，单话模式只保留确认按钮", () => {
    const chaptersMode = render({
      onlyLabel: "仅导出分话",
      includeLabel: "未分组另存",
    });
    expect(chaptersMode).toContain("未分组另存");
    expect(chaptersMode).toContain("仅导出分话");
    expect(chaptersMode).toMatch(
      /<button[^>]*class="btn btn-tonal"[^>]*title="未分组另存"[^>]*>未分组另存<\/button>/,
    );
    expect(chaptersMode).toMatch(
      /<button[^>]*class="btn btn-primary"[^>]*title="仅导出分话"[^>]*>仅导出分话<\/button>/,
    );

    const singleMode = render({
      title: "导出本话",
      message: "将导出「第一话」（共 2 页）。",
      hint: "仅导出这一话的页面；其他话与未分组页不会包含在内。",
      onlyLabel: "导出本话",
      filenamePreview: "第一话.cbz",
    });
    expect(singleMode).toContain("导出本话");
    expect(singleMode).toContain("将导出「第一话」（共 2 页）。");
    expect(singleMode).not.toContain("未分组另存");
    expect(singleMode).not.toContain('class="btn btn-tonal"');
    expect(singleMode).toMatch(
      /<button[^>]*class="btn btn-primary"[^>]*title="导出本话"[^>]*>导出本话<\/button>/,
    );
  });

  it("忙碌时禁用勾选框、取消按钮与确认按钮", () => {
    const html = render({
      busy: true,
      includeLabel: "未分组另存",
    });
    expect(html).toMatch(/type="checkbox"[^>]*disabled/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>取消<\/button>/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>未分组另存<\/button>/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>导出全部话<\/button>/);
  });

  it("源码接入：勾选变化回调传递布尔值、按模式渲染按钮与提示条文案", () => {
    const src = Object.values(dialogSource)[0] ?? "";
    expect(src).toContain("checked={noBookPrefix}");
    expect(src).toContain(
      "onChange={(e) => onToggleNoBookPrefix(e.target.checked)}",
    );
    expect(src).toContain("disabled={busy}");
    expect(src).toContain("onClick={() => onConfirm(true)}");
    expect(src).toContain("onClick={() => onConfirm(false)}");
    expect(src).toContain("{includeLabel ? (");
    expect(src).toContain('aria-live="polite"');
    expect(src).toContain("tr(\"文件名不带书名\")");
  });

  it("英文界面：新增说明与标签均已本地化且无中文残留", () => {
    setLanguagePref("en");
    const html = render({
      title: "Export all chapters",
      message: "2 chapters will be exported.",
      hint: "Each chapter is exported as a CBZ.",
      onlyLabel: "Export all chapters",
      noBookPrefix: true,
      filenamePreview: "Chapter01.cbz",
    });
    expect(html).toContain("Omit book title in file name");
    expect(html).toContain("Example final file name");
    expect(html).toContain("On: file names and the title inside the CBZ keep only the chapter name");
    expect(html).not.toMatch(/[\u4e00-\u9fff]/);

    expect(translate("已开启「文件名不带书名」：分话导出为「话名.cbz」，包内标题只保留话名")).toContain(
      "Omit book title in file name",
    );
    expect(translate("已关闭「文件名不带书名」：分话导出恢复为「书名-话名.cbz」")).toContain(
      "Omit book title in file name",
    );
  });
});
