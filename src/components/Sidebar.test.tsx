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
