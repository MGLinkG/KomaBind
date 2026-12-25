import { beforeEach, describe, expect, it } from "vitest";
import { setLanguagePref } from "@/i18n";
import { planAppendImages } from "./addImages";
import type { Chapter, ComicTask, PageImage } from "@/types";

const page = (name: string): PageImage => ({
  path: `/comic/${name}`,
  filename: name,
});

function makeTask(chapters: Chapter[] = []): Pick<ComicTask, "pages" | "chapters"> {
  return {
    pages: [{ ...page("001.jpg"), origIndex: 0 }, { ...page("002.jpg"), origIndex: 1 }],
    chapters,
  };
}

beforeEach(() => {
  setLanguagePref("zh");
});

describe("planAppendImages：追加上传页与去重", () => {
  it("按路径去重（已有 + 本次重复），新页 origIndex 接在末尾", () => {
    const task = makeTask();
    const incoming = [page("002.jpg"), page("003.jpg"), page("003.jpg"), page("004.jpg")];
    const plan = planAppendImages(task, incoming);
    expect(plan).not.toBeNull();
    expect(plan!.added).toBe(2);
    expect(plan!.skipped).toBe(2);
    expect(plan!.pages.map((p) => p.filename)).toEqual([
      "001.jpg",
      "002.jpg",
      "003.jpg",
      "004.jpg",
    ]);
    expect(plan!.pages.map((p) => p.origIndex)).toEqual([0, 1, 2, 3]);
    expect(plan!.chapters).toBe(task.chapters);
    expect(plan!.createdChapters).toBe(0);
  });

  it("没有新页时返回 null", () => {
    const task = makeTask();
    expect(planAppendImages(task, [page("001.jpg"), page("002.jpg")])).toBeNull();
    expect(planAppendImages(task, [])).toBeNull();
  });
});

describe("planAppendImages：按子文件夹分组建话", () => {
  it("为有新增页的分组依次创建默认名话，跳过全部重复的组", () => {
    const task = makeTask([
      { id: "c1", name: "第一话", paths: ["/comic/001.jpg"], autoName: true },
      { id: "c2", name: "序章", paths: [], autoName: false },
    ]);
    const incoming = [
      page("001.jpg"),
      page("101.jpg"),
      page("102.jpg"),
      page("201.jpg"),
    ];
    const plan = planAppendImages(task, incoming, [
      { paths: ["/comic/001.jpg"] }, // 全部重复 → 不建话
      { paths: ["/comic/101.jpg", "/comic/102.jpg"] },
      { paths: [] },
      { paths: ["/comic/201.jpg"] },
    ]);
    expect(plan).not.toBeNull();
    expect(plan!.added).toBe(3);
    expect(plan!.skipped).toBe(1);
    expect(plan!.createdChapters).toBe(2);
    expect(plan!.chapters).toHaveLength(4);
    const created = plan!.chapters.slice(2);
    // 现有第一话（最大序号 1）+ 自定义名「序章」不占号，分组新建从第二话依次递增
    expect(created.map((c) => c.name)).toEqual(["第二话", "第三话"]);
    expect(created.every((c) => c.autoName === true)).toBe(true);
    expect(created[0].paths).toEqual(["/comic/101.jpg", "/comic/102.jpg"]);
    expect(created[1].paths).toEqual(["/comic/201.jpg"]);
    // 原有话保持不变
    expect(plan!.chapters[1]).toEqual(task.chapters[1]);
  });

  it("分组路径中的重复页会被剔除；全为空时不改动原 chapters 引用", () => {
    const task = makeTask();
    const plan = planAppendImages(task, [page("101.jpg"), page("101.jpg")], [
      { paths: ["/comic/101.jpg", "/comic/101.jpg"] },
      { paths: ["/comic/001.jpg"] },
    ]);
    expect(plan!.createdChapters).toBe(1);
    expect(plan!.chapters[0].name).toBe("第一话");
    expect(plan!.chapters[0].paths).toEqual(["/comic/101.jpg"]);

    const none = planAppendImages(task, [page("003.jpg")], [{ paths: ["/comic/001.jpg"] }]);
    expect(none!.createdChapters).toBe(0);
    expect(none!.chapters).toBe(task.chapters);
  });

  it("新建话名随界面语言变化", () => {
    setLanguagePref("en");
    const task = makeTask();
    const plan = planAppendImages(task, [page("101.jpg")], [{ paths: ["/comic/101.jpg"] }]);
    expect(plan!.chapters[0].name).toBe("Chapter 1");
  });

  it("任务已启用序号前缀时，分组新建的话继承编号标记", () => {
    const task = makeTask([
      { id: "c1", name: "女仆", paths: ["/comic/001.jpg"], numbered: true },
    ]);
    const plan = planAppendImages(task, [page("101.jpg")], [
      { paths: ["/comic/101.jpg"] },
    ]);
    const created = plan!.chapters[1];
    expect(created.numbered).toBe(true);
    expect(created.name).toBe("第一话");

    const plain = planAppendImages(makeTask(), [page("101.jpg")], [
      { paths: ["/comic/101.jpg"] },
    ]);
    expect(plain!.chapters[0].numbered).toBeUndefined();
  });
});
