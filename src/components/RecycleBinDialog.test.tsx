import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import RecycleBinDialog from "./RecycleBinDialog";
import { setLanguagePref } from "@/i18n";
import {
  addPageDeletion,
  addTaskDeletion,
  type RecycleEntry,
} from "@/lib/recycleBin";
import type { ComicTask, PageImage } from "@/types";

const noop = () => {};

function page(n: number): PageImage {
  return {
    path: `/comic/${String(n).padStart(3, "0")}.jpg`,
    filename: `${String(n).padStart(3, "0")}.jpg`,
  };
}

function makeTask(over: Partial<ComicTask> = {}): ComicTask {
  return {
    id: "t1",
    title: "测试漫画",
    author: "作者",
    series: "系列",
    volume: "1",
    readingDirection: "RightToLeft",
    pages: [page(1), page(2), page(3), page(4)],
    sourceDir: "/comic",
    chapters: [],
    ...over,
  };
}

function render(entries: RecycleEntry[], tasks: ComicTask[] = []): string {
  return renderToStaticMarkup(
    <RecycleBinDialog
      open
      entries={entries}
      tasks={tasks}
      onClose={noop}
      onRestore={noop}
      onPurge={noop}
      onClearAll={noop}
    />,
  );
}

describe("回收站弹窗：渲染与分组展示", () => {
  beforeEach(() => {
    setLanguagePref("zh");
  });

  it("关闭时不渲染", () => {
    const html = renderToStaticMarkup(
      <RecycleBinDialog
        open={false}
        entries={[]}
        tasks={[]}
        onClose={noop}
        onRestore={noop}
        onPurge={noop}
        onClearAll={noop}
      />,
    );
    expect(html).toBe("");
  });

  it("空状态显示说明与空状态文案，不显示列表和清空按钮", () => {
    const html = render([]);
    expect(html).toContain("回收站是空的");
    expect(html).toContain("删除的图片与移除的任务会暂存在这里，可随时还原。");
    expect(html).toContain("仅保留本次运行，退出后自动清空。");
    expect(html).not.toContain("清空回收站");
    expect(html).not.toContain("回收站内容");
  });

  it("按原任务分组；跨原话时显示二级小节，单页行带原话/原页码/删除时间", () => {
    const task = makeTask({
      pages: [page(1), page(3), page(4)],
      chapters: [
        { id: "c1", name: "第一话", paths: [page(1).path] },
        { id: "c2", name: "第二话", paths: [page(3).path, page(4).path] },
      ],
    });
    const entries = addPageDeletion([], {
      task,
      pageIndex: 0,
      taskIndex: 0,
      now: 1_700_000_000_000,
      id: "p1",
    });
    const entries2 = addPageDeletion(entries, {
      task: { ...task, pages: [page(3), page(4)] },
      pageIndex: 1,
      taskIndex: 0,
      now: 1_700_000_060_000,
      id: "p3",
    });
    const html = render(entries2, [task]);
    expect(html).toContain("测试漫画");
    expect(html).toContain("2 项");
    expect(html).toContain("第一话");
    expect(html).toContain("第二话");
    // 二级小节头（含条数）与行内信息
    expect(html).toContain("原第 1 页");
    expect(html).toContain("原第 2 页");
    expect(html).toContain("还原");
    expect(html).toContain("彻底删除");
    expect(html).toContain("还原本组全部");
    expect(html).toContain("清空回收站");
    expect(html).toContain("不会删除磁盘原图，仅清除回收站记录");
  });

  it("单页记录只来自一个话时不渲染二级小节头，行内显示原话标签", () => {
    const task = makeTask({
      pages: [page(1), page(3), page(4)],
      chapters: [{ id: "c1", name: "第一话", paths: [page(1).path, page(3).path, page(4).path] }],
    });
    const entries = addPageDeletion([], {
      task,
      pageIndex: 0,
      taskIndex: 0,
      now: 1000,
      id: "p1",
    });
    const html = render(entries, [task]);
    // 小节头不渲染，但行内保留原话标签
    expect(html).toContain("原属「第一话」");
    expect(html).not.toContain("rbin-section-head");
  });

  it("整本任务卡片置顶显示并带预览开关与整本还原/彻底删除", () => {
    const task = makeTask({
      chapters: [
        { id: "c1", name: "第一话", paths: [page(1).path, page(2).path] },
        { id: "empty", name: "空话", paths: [] },
      ],
    });
    const entries = addTaskDeletion([], {
      task,
      taskIndex: 0,
      now: 1_700_000_000_000,
      id: "w1",
    });
    const html = render(entries, []);
    expect(html).toContain("整本任务已移除");
    expect(html).toContain("4 页 · 2 话");
    expect(html).toContain("展开预览");
    expect(html).toContain("还原整本");
    expect(html).toContain("彻底删除任务「测试漫画」");
    expect(html).toContain("还原任务「测试漫画」");
    expect(html).toContain('aria-expanded="false"');
  });

  it("同组同时有整本快照与早先删除的单页时同时渲染卡片与单页行", () => {
    const original = makeTask();
    const entries = addPageDeletion([], {
      task: original,
      pageIndex: 1,
      taskIndex: 0,
      now: 1000,
      id: "p2",
    });
    const remaining = makeTask({
      pages: [page(1), page(3), page(4)],
      chapters: [{ id: "c1", name: "第一话", paths: [page(1).path, page(3).path, page(4).path] }],
    });
    const withTask = addTaskDeletion(entries, {
      task: remaining,
      taskIndex: 0,
      now: 2000,
      id: "w1",
    });
    const html = render(withTask, []);
    expect(html).toContain("整本任务已移除");
    expect(html).toContain("002.jpg");
    expect(html).toContain("还原本组全部");
    expect(html).toContain("2 项");
  });

  it("英文界面无中文残留并显示英文文案", () => {
    setLanguagePref("en");
    const task = makeTask({ title: "Test Manga" });
    const entries = addPageDeletion([], {
      task,
      pageIndex: 1,
      taskIndex: 0,
      now: 1000,
      id: "p2",
    });
    const html = render(entries, [task]);
    expect(html).toContain("Recycle Bin");
    expect(html).toContain("002.jpg");
    expect(html).toContain("Was page 2");
    expect(html).toContain("Restore all in group");
    expect(html).toContain("Empty Recycle Bin");
    expect(html).not.toMatch(/[\u4e00-\u9fff]/);
  });
});
