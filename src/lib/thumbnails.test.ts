import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  pending: [] as {
    path: string;
    resolve: (v: string) => void;
    reject: (e: unknown) => void;
  }[],
}));

vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (p: string) => `asset://${p}`,
}));

vi.mock("./api", () => ({
  getThumbnail: vi.fn(
    (path: string) =>
      new Promise<string>((resolve, reject) => {
        hoisted.pending.push({ path, resolve, reject });
      }),
  ),
}));

import { getThumbnail } from "./api";
import {
  cancelPrewarm,
  getPrewarmProgress,
  invalidateThumbnails,
  peekThumbnail,
  prioritizeThumbnail,
  prewarmThumbnails,
  requestThumbnail,
} from "./thumbnails";

const mockGet = vi.mocked(getThumbnail);

/** 等待 Promise 链与队列泵推进完微任务。 */
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe("缩略图加载调度", () => {
  beforeEach(() => {
    cancelPrewarm();
    invalidateThumbnails();
    hoisted.pending.length = 0;
    mockGet.mockClear();
  });

  it("并发上限 6，完成一个再启动下一个", async () => {
    const paths = Array.from({ length: 8 }, (_, i) => `/comic/${i}.jpg`);
    const reqs = paths.map((p) => requestThumbnail(p));
    expect(mockGet).toHaveBeenCalledTimes(6);
    expect(hoisted.pending).toHaveLength(6);

    hoisted.pending[0].resolve("/cache/0.jpg");
    await flush();
    expect(mockGet).toHaveBeenCalledTimes(7);
    expect(hoisted.pending).toHaveLength(7);

    // 依次完成剩余请求
    for (let i = 1; i < 6; i++) {
      hoisted.pending[i].resolve(`/cache/${i}.jpg`);
    }
    await flush();
    expect(mockGet).toHaveBeenCalledTimes(8);
    hoisted.pending[6].resolve("/cache/6.jpg");
    hoisted.pending[7].resolve("/cache/7.jpg");

    const urls = await Promise.all(reqs.map((r) => r.promise));
    expect(urls).toEqual([
      "asset:///cache/0.jpg",
      "asset:///cache/1.jpg",
      "asset:///cache/2.jpg",
      "asset:///cache/3.jpg",
      "asset:///cache/4.jpg",
      "asset:///cache/5.jpg",
      "asset:///cache/6.jpg",
      "asset:///cache/7.jpg",
    ]);
  });

  it("同一路径去重且结果被记住，重复请求不再 invoke", async () => {
    const a = requestThumbnail("/comic/a.jpg");
    const a2 = requestThumbnail("/comic/a.jpg");
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(hoisted.pending).toHaveLength(1);

    hoisted.pending[0].resolve("/cache/a.jpg");
    const [u1, u2] = await Promise.all([a.promise, a2.promise]);
    expect(u1).toBe("asset:///cache/a.jpg");
    expect(u2).toBe(u1);
    expect(peekThumbnail("/comic/a.jpg")).toBe(u1);

    const again = await requestThumbnail("/comic/a.jpg").promise;
    expect(again).toBe(u1);
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it("尚未开始的排队任务在取消后被丢弃", async () => {
    const reqs = Array.from({ length: 8 }, (_, i) => requestThumbnail(`/comic/${i}.jpg`));
    expect(mockGet).toHaveBeenCalledTimes(6);

    // 第 7、8 个还在排队，订阅者取消 → 不再启动
    reqs[6].cancel();
    reqs[7].cancel();

    for (let i = 0; i < 6; i++) {
      hoisted.pending[i].resolve(`/cache/${i}.jpg`);
    }
    await flush();
    expect(mockGet).toHaveBeenCalledTimes(6);
    expect(hoisted.pending).toHaveLength(6);
  });

  it("生成失败时回退到原图 URL 并记住", async () => {
    const req = requestThumbnail("/comic/bad.jpg");
    hoisted.pending[0].reject(new Error("decode failed"));
    await expect(req.promise).resolves.toBe("asset:///comic/bad.jpg");
    expect(peekThumbnail("/comic/bad.jpg")).toBe("asset:///comic/bad.jpg");

    await expect(requestThumbnail("/comic/bad.jpg").promise).resolves.toBe(
      "asset:///comic/bad.jpg",
    );
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it("清理缓存后失效：旧记忆清空、在途旧结果作废、重新请求", async () => {
    const first = requestThumbnail("/comic/c.jpg");
    // 在途时缓存被清理
    invalidateThumbnails();
    hoisted.pending[0].resolve("/cache/c.jpg");
    await expect(first.promise).resolves.toBe("");
    expect(peekThumbnail("/comic/c.jpg")).toBeNull();

    // 重新请求会再次 invoke（新 generation 独立 key）
    const second = requestThumbnail("/comic/c.jpg");
    expect(mockGet).toHaveBeenCalledTimes(2);
    hoisted.pending[1].resolve("/cache/c2.jpg");
    await expect(second.promise).resolves.toBe("asset:///cache/c2.jpg");
    expect(peekThumbnail("/comic/c.jpg")).toBe("asset:///cache/c2.jpg");
  });
});

describe("裁剪缩略图缓存身份", () => {
  beforeEach(() => {
    cancelPrewarm();
    invalidateThumbnails();
    hoisted.pending.length = 0;
    mockGet.mockClear();
  });

  it("同一路径的不同裁剪区域分别请求、分别记忆", async () => {
    const cropA = { x: 0, y: 0, width: 0.5, height: 0.5 };
    const cropB = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };
    const a = requestThumbnail("/comic/p.jpg", cropA);
    const b = requestThumbnail("/comic/p.jpg", cropB);
    const plain = requestThumbnail("/comic/p.jpg");
    expect(mockGet).toHaveBeenCalledTimes(3);
    expect(hoisted.pending).toHaveLength(3);

    hoisted.pending[0].resolve("/cache/crop-a.jpg");
    hoisted.pending[1].resolve("/cache/crop-b.jpg");
    hoisted.pending[2].resolve("/cache/plain.jpg");
    await Promise.all([a.promise, b.promise, plain.promise]);

    expect(peekThumbnail("/comic/p.jpg", cropA)).toBe("asset:///cache/crop-a.jpg");
    expect(peekThumbnail("/comic/p.jpg", cropB)).toBe("asset:///cache/crop-b.jpg");
    expect(peekThumbnail("/comic/p.jpg")).toBe("asset:///cache/plain.jpg");
    // 相同裁剪再次请求直接命中
    await expect(requestThumbnail("/comic/p.jpg", cropA).promise).resolves.toBe(
      "asset:///cache/crop-a.jpg",
    );
    expect(mockGet).toHaveBeenCalledTimes(3);
  });
});

describe("缩略图全量预热", () => {
  beforeEach(() => {
    cancelPrewarm();
    invalidateThumbnails();
    hoisted.pending.length = 0;
    mockGet.mockClear();
  });

  /** 依次完成当前所有在途请求，直到队列清空。 */
  async function drainAll() {
    while (hoisted.pending.length > 0) {
      const batch = hoisted.pending.splice(0);
      for (const p of batch) {
        const name = p.path.split("/").pop() ?? "x";
        p.resolve(`/cache/${name}`);
      }
      await flush();
    }
  }

  it("预热会为全部路径生成缩略图并回报进度", async () => {
    const paths = Array.from({ length: 8 }, (_, i) => `/comic/${i}.jpg`);
    prewarmThumbnails(paths);
    expect(mockGet).toHaveBeenCalledTimes(6);
    expect(getPrewarmProgress()).toEqual({ total: 8, done: 0, running: true });

    await drainAll();
    expect(mockGet).toHaveBeenCalledTimes(8);
    expect(getPrewarmProgress()).toEqual({ total: 8, done: 8, running: false });
    for (const p of paths) expect(peekThumbnail(p)).not.toBeNull();
  });

  it("滚动到尚未预热的页时插队优先启动", async () => {
    const paths = Array.from({ length: 8 }, (_, i) => `/comic/${i}.jpg`);
    prewarmThumbnails(paths);
    // 队列中等待的是第 7、8 页（索引 6、7）；第 8 页进入视口 → 插到队首
    prioritizeThumbnail("/comic/7.jpg");
    hoisted.pending[0].resolve("/cache/0.jpg");
    await flush();
    // 下一个启动的应是插队的第 8 页
    expect(mockGet).toHaveBeenLastCalledWith("/comic/7.jpg");
    expect(hoisted.pending.at(-1)?.path).toBe("/comic/7.jpg");

    await drainAll();
    expect(peekThumbnail("/comic/7.jpg")).toBe("asset:///cache/7.jpg");
    expect(getPrewarmProgress().running).toBe(false);
  });

  it("取消预热后未开始的任务移出队列", async () => {
    prewarmThumbnails(Array.from({ length: 8 }, (_, i) => `/comic/${i}.jpg`));
    expect(mockGet).toHaveBeenCalledTimes(6);

    cancelPrewarm();
    for (let i = 0; i < 6; i++) hoisted.pending[i].resolve(`/cache/${i}.jpg`);
    await flush();
    expect(mockGet).toHaveBeenCalledTimes(6);
    expect(hoisted.pending).toHaveLength(6);
    expect(getPrewarmProgress().running).toBe(false);
  });

  it("清理缓存后自动重启当前预热", async () => {
    prewarmThumbnails(["/comic/x.jpg", "/comic/y.jpg"]);
    expect(mockGet).toHaveBeenCalledTimes(2);
    const old = hoisted.pending.splice(0);

    invalidateThumbnails();
    // 旧结果作废，同路径重新请求
    for (const p of old) p.resolve("/cache/old.jpg");
    await flush();
    expect(mockGet).toHaveBeenCalledTimes(4);
    expect(hoisted.pending.map((p) => p.path)).toEqual(["/comic/x.jpg", "/comic/y.jpg"]);

    for (const p of hoisted.pending.splice(0)) {
      p.resolve(`/cache/${p.path.split("/").pop()}`);
    }
    await flush();
    expect(peekThumbnail("/comic/x.jpg")).toBe("asset:///cache/x.jpg");
    expect(peekThumbnail("/comic/y.jpg")).toBe("asset:///cache/y.jpg");
    expect(getPrewarmProgress()).toEqual({ total: 2, done: 2, running: false });
  });
});
