import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import MoveToChapterDialog from "./MoveToChapterDialog";
import { setLanguagePref, translate } from "@/i18n";
import type { Chapter } from "@/types";

const dialogSource = import.meta.glob("./MoveToChapterDialog.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const noop = () => {};

const chapters: Chapter[] = [
  { id: "ch1", name: "第一话", paths: ["/comic/001.jpg"] },
  { id: "ch2", name: "第二话", paths: ["/comic/002.jpg", "/comic/003.jpg"] },
  { id: "ch3", name: "空话", paths: [] },
];

function render(
  targets = chapters.map((chapter) => ({
    chapter,
    count: chapter.paths.length,
  })),
  selectedCount = 2,
): string {
  return renderToStaticMarkup(
    <MoveToChapterDialog
      chapters={chapters}
      targets={targets}
      selectedCount={selectedCount}
      onCancel={noop}
      onConfirm={noop}
    />,
  );
}

describe("移动到话弹窗", () => {
  beforeEach(() => {
    setLanguagePref("zh");
  });

  it("列出可选目标话（含空话与页数），默认选中第一个目标", () => {
    const html = render();
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("移动到话");
    expect(html).toContain("将已选的 2 页移动到目标话");
    expect(html).toContain("目标话");
    const radios = html.match(/role="radio"/g) ?? [];
    expect(radios).toHaveLength(3);
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('aria-checked="false"');
    // 空话也作为可选目标并显示 0 页
    expect(html).toContain("空话");
    expect(html).toContain('<span class="move-target-count">0 页</span>');
    expect(html).toContain('<span class="move-target-count">1 页</span>');
    expect(html).toContain('<span class="move-target-count">2 页</span>');
    // 默认选中第一个目标，提交按钮可用且显示移动页数
    expect(html).toMatch(
      /<button[^>]*role="radio"[^>]*aria-checked="true"[^>]*title="第一话"/,
    );
    expect(html).toContain('title="移入「第一话」"');
    expect(html).toMatch(
      /<button[^>]*class="btn btn-primary"[^>]*title="移入「第一话」"[^>]*>移动 2 页<\/button>/,
    );
  });

  it("没有可选目标话时显示提示并禁用提交按钮", () => {
    const html = render([], 1);
    expect(html).toContain("没有可移动的话");
    expect(html).not.toContain('role="radiogroup"');
    expect(html).toMatch(
      /<button[^>]*class="btn btn-primary"[^>]*disabled=""[^>]*>移动 1 页<\/button>/,
    );
  });

  it("点击遮罩与 Esc 取消，确认时回传选中目标话 id", () => {
    const src = Object.values(dialogSource)[0] ?? "";
    expect(src).toContain('if (e.target === e.currentTarget) onCancel();');
    expect(src).toContain('e.key === "Escape"');
    expect(src).toContain("cancelRef.current();");
    expect(src).toContain("onClick={() => setTargetId(chapter.id)}");
    expect(src).toContain("if (chosen) onConfirm(chosen.chapter.id);");
    expect(src).toContain("chapterColorIndex(chapters, chapter.id)");
    expect(src).toContain("chapterDisplayName(chapters, chapter)");
    // 关闭按钮带 Esc 提示
    expect(src).toContain('title={t("关闭（Esc）")}');
  });

  it("英文界面完整本地化", () => {
    setLanguagePref("en");
    expect(translate("移动到话")).toBe("Move to chapter");
    expect(translate("移动到话…")).toBe("Move to chapter…");
    expect(translate("目标话")).toBe("Target chapter");
    expect(translate("移动 {{n}} 页", { n: 2 })).toBe("Move 2 pages");
    expect(translate("移入「{{name}}」", { name: "Ch 2" })).toBe(
      'Move into "Ch 2"',
    );
    const html = renderToStaticMarkup(
      <MoveToChapterDialog
        chapters={[{ id: "c1", name: "Ch 1", paths: [] }]}
        targets={[{ chapter: { id: "c1", name: "Ch 1", paths: [] }, count: 0 }]}
        selectedCount={2}
        onCancel={noop}
        onConfirm={noop}
      />,
    );
    expect(html).toContain("Move to chapter");
    expect(html).toContain("Move 2 pages");
    expect(html).not.toMatch(/[\u4e00-\u9fff]/);
  });
});
