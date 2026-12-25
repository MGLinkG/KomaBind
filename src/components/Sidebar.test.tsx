import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import Sidebar from "./Sidebar";
import { setLanguagePref } from "@/i18n";
import type { ComicTask } from "@/types";

const noop = () => {};

function task(id: string, title: string): ComicTask {
  return {
    id,
    title,
    author: "",
    series: "",
    volume: "",
    readingDirection: "LeftToRight",
    pages: [],
    sourceDir: null,
    chapters: [],
  };
}

function render(collapsed: boolean, recycleCount: number): string {
  return renderToStaticMarkup(
    <Sidebar
      tasks={[task("t1", "书一")]}
      activeId="t1"
      busy={false}
      collapsed={collapsed}
      onToggle={noop}
      onSelect={noop}
      onRenameTask={noop}
      onScan={noop}
      onCreateTask={noop}
      onImportCbz={noop}
      onRemove={noop}
      recycleCount={recycleCount}
      onOpenRecycle={noop}
    />,
  );
}

describe("侧栏：回收站入口", () => {
  beforeEach(() => {
    setLanguagePref("zh");
  });

  it("展开态底部显示回收站按钮与数量角标", () => {
    const html = render(false, 3);
    expect(html).toContain("sidebar-foot");
    expect(html).toContain("回收站");
    expect(html).toContain("回收站（3 项）");
    expect(html).toContain("recycle-badge");
    expect(html).toContain(">3<");
  });

  it("无记录时不显示角标，仅保留回收站入口", () => {
    const html = render(false, 0);
    expect(html).toContain("回收站");
    expect(html).not.toContain("recycle-badge");
    expect(html).not.toContain("回收站（0 项）");
  });

  it("收起态保留图标按钮与角标，超过 99 显示 99+", () => {
    const html = render(true, 120);
    expect(html).toContain("sidebar-recycle rail-btn");
    expect(html).toContain("recycle-badge");
    expect(html).toContain("99+");
    expect(html).toContain("回收站（120 项）");
  });
});

describe("侧栏：导入 CBZ 入口", () => {
  beforeEach(() => {
    setLanguagePref("zh");
  });

  it("展开态显示「导入 CBZ」按钮", () => {
    const html = render(false, 0);
    expect(html).toContain("导入 CBZ");
    expect(html).toContain("导入 CBZ 漫画包（可多选，每本一个任务）");
  });

  it("收起态保留导入 CBZ 图标按钮（仅 aria-label）", () => {
    const html = render(true, 0);
    expect(html).toContain('aria-label="导入 CBZ"');
  });

  it("英文界面显示 Import CBZ 且无中文残留", () => {
    setLanguagePref("en");
    const html = render(false, 0);
    expect(html).toContain("Import CBZ");
    expect(html).not.toContain("导入 CBZ");
    expect(html).not.toContain("扫描文件夹");
  });
});
