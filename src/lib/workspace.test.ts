import { describe, expect, it } from "vitest";
import type { ComicTask, PackOptions } from "@/types";
import type { RecycleEntry } from "./recycleBin";
import {
  buildWorkspaceSnapshot,
  collectReferencedPagePaths,
  DEFAULT_WORKSPACE_AUTO_SAVE,
  WORKSPACE_SAVE_DEBOUNCE_MS,
  WORKSPACE_SNAPSHOT_VERSION,
} from "./workspace";

const options: PackOptions = { padZeroes: true, writeComicinfo: true };

function task(id: string, paths: string[]): ComicTask {
  return {
    id,
    title: `书 ${id}`,
    author: "",
    series: "",
    volume: "",
    readingDirection: "LeftToRight",
    pages: paths.map((path) => ({ path, filename: path.split("/").pop() ?? "" })),
    sourceDir: null,
    chapters: [],
  };
}

describe("工作区快照构造", () => {
  it("默认开启自动保存，快照带版本与时间戳", () => {
    expect(DEFAULT_WORKSPACE_AUTO_SAVE).toBe(true);
    expect(WORKSPACE_SAVE_DEBOUNCE_MS).toBeGreaterThan(0);
    const snap = buildWorkspaceSnapshot(
      [task("a", ["/p/1.jpg"]), task("b", [])],
      "b",
      options,
      1000,
    );
    expect(snap).toEqual({
      version: WORKSPACE_SNAPSHOT_VERSION,
      savedAt: 1000,
      tasks: [task("a", ["/p/1.jpg"]), task("b", [])],
      activeId: "b",
      options,
    });
    expect(snap.options).not.toBe(options);
  });

  it("选中任务不存在时回退第一本，所有任务为空时为 null", () => {
    const tasks = [task("a", ["/p/1.jpg"]), task("b", [])];
    expect(buildWorkspaceSnapshot(tasks, "missing", options).activeId).toBe("a");
    expect(buildWorkspaceSnapshot(tasks, null, options).activeId).toBe("a");
    expect(buildWorkspaceSnapshot([], null, options).activeId).toBeNull();
  });
});

describe("引用页面路径收集", () => {
  it("合并任务、回收站单页与整本任务快照中的路径并去重", () => {
    const tasks = [task("a", ["/p/1.jpg", "/p/2.jpg"])];
    const entries = [
      {
        kind: "page",
        id: "rb1",
        page: { path: "/p/3.jpg", filename: "3.jpg" },
      },
      {
        kind: "task",
        id: "rb2",
        task: task("b", ["/p/2.jpg", "/p/4.jpg"]),
      },
    ] as unknown as RecycleEntry[];
    expect(collectReferencedPagePaths(tasks, entries).sort()).toEqual([
      "/p/1.jpg",
      "/p/2.jpg",
      "/p/3.jpg",
      "/p/4.jpg",
    ]);
    expect(collectReferencedPagePaths([], [])).toEqual([]);
  });
});
