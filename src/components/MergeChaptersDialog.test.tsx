import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import MergeChaptersDialog from "./MergeChaptersDialog";
import { setLanguagePref } from "@/i18n";
import type { Chapter } from "@/types";

const mergeSource = import.meta.glob("./MergeChaptersDialog.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;
const chapterViewSource = import.meta.glob("./ChapterView.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;
const appSource = import.meta.glob("../App.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const noop = () => {};

const chapters: Chapter[] = [
  { id: "ch1", name: "第一话", paths: ["/comic/001.jpg", "/comic/002.jpg"] },
  { id: "ch2", name: "第二话", paths: ["/comic/003.jpg"] },
  { id: "ch3", name: "第三话", paths: [] },
];
const pages = [
  { path: "/comic/001.jpg", filename: "001.jpg" },
  { path: "/comic/002.jpg", filename: "002.jpg" },
  { path: "/comic/003.jpg", filename: "003.jpg" },
];

function render(): string {
  return renderToStaticMarkup(
    <MergeChaptersDialog
      chapters={chapters}
      pages={pages}
      targetId="ch2"
      onCancel={noop}
      onConfirm={noop}
    />,
  );
}

describe("合并话弹窗", () => {
  beforeEach(() => {
    setLanguagePref("zh");
  });

  it("列出目标话之外的其他话供勾选，默认保留目标话名且未选择时不可提交", () => {
    const html = render();
    expect(html).toContain('role="dialog"');
    expect(html).toContain("合并话");
    expect(html).toContain("选择要并入「第二话」的其他话；合并后页面按整本页序排列，未分组页不受影响。");
    expect(html).toContain("要合并的话");
    expect(html).toContain("第一话");
    expect(html).toContain("第三话");
    // 目标话自身不出现在待合并勾选列表，只出现在目标卡片与名称沿用按钮
    const checkboxes = html.match(/type="checkbox"/g) ?? [];
    expect(checkboxes).toHaveLength(2);
    expect(html).toContain("请至少选择 1 个要合并的话");
    expect(html).toContain('value="第二话"');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>合并话<\/button>/);
    expect(html).toContain("沿用「第二话」");
    expect(html).toContain("「 (2)」后缀");
  });

  it("合并后与保留的话重名：使用重名弹窗，确认时传最终名称并支持取消返回", () => {
    const src = Object.values(mergeSource)[0] ?? "";
    expect(src).toContain("hasNameConflict(remainingNames, trimmed)");
    expect(src).toMatch(/<NameConflictDialog[\s\S]*kind="chapter"[\s\S]*onCancel=\{\(\) => setConflictName\(null\)\}[\s\S]*onConfirm=\{\(finalName\) => onConfirm\(sourceIds, finalName\)\}/);
    expect(src).toContain("remainingNames = others");
  });

  it("分话右键菜单提供「合并话…」入口，并在确认后交给上层合并", () => {
    const src = Object.values(chapterViewSource)[0] ?? "";
    expect(src).toContain('t("合并话…")');
    expect(src).toMatch(/<MergeChaptersDialog[\s\S]*onConfirm=\{\(sourceIds, name\) => \{[\s\S]*onMergeChapters\(targetId, sourceIds, name\)/);
    // 至少两话才可合并
    expect(src).toContain("chapters.length < 2");
  });

  it("App 将合并话、建话、任务创建/重命名/扫描/CBZ 导入均接入重名处理", () => {
    const src = Object.values(appSource)[0] ?? "";
    expect(src).toContain("const handleMergeChapters = useCallback");
    expect(src).toContain("mergeChapters(before, task.pages, targetId, sourceIds, name)");
    expect(src).toContain("survivingChapterNamesAfterCreate(task.chapters, paths)");
    expect(src).toContain("const handleConfirmCreate = useCallback");
    expect(src).toContain("ensureUniqueName(\n        \"task\",\n        title,");
    expect(src).toContain("await ensureUniqueName(\"task\", item.title");
    expect(src).toContain("await ensureUniqueName(\"task\", candidate");
    expect(src).toContain("await ensureUniqueName(\"chapter\", rawName, existingNames)");
    expect(src).toContain("ensureUniqueName(\"chapter\", trimmed, existingNames)");
    expect(src).toContain("<NameConflictDialog");
  });

  it("英文界面完整本地化且无中文残留", () => {
    setLanguagePref("en");
    const html = render();
    expect(html).toContain("Merge chapters");
    expect(html).toContain("Chapters to merge");
    expect(html).toContain("Keep an existing name:");
    expect(html).toContain('value="第二话"');
    // 只有数据里的话名（用户内容）可以是中文，界面固定文案不得残留中文
    const textOnly = html.replaceAll("第一话", "").replaceAll("第二话", "").replaceAll("第三话", "");
    expect(textOnly).not.toMatch(/[\u4e00-\u9fff]/);
  });
});
