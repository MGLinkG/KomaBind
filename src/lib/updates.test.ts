import { describe, expect, it, vi } from "vitest";
import { checkLatestRelease, compareVersions, parseRelease, parseVersion } from "./updates";

describe("版本号解析与比较", () => {
  it("解析前导 v 与预构建后缀", () => {
    expect(parseVersion("v0.1.1")).toEqual([0, 1, 1]);
    expect(parseVersion("1.2.3-beta.1")).toEqual([1, 2, 3]);
  });

  it("按数字段比较而非字典序", () => {
    expect(compareVersions("0.1.10", "0.1.2")).toBeGreaterThan(0);
    expect(compareVersions("v0.1.1", "0.1.1")).toBe(0);
    expect(compareVersions("0.2.0", "0.1.9")).toBeGreaterThan(0);
    expect(compareVersions("0.1.0", "1.0.0")).toBeLessThan(0);
  });
});

describe("Release 响应解析", () => {
  it("提取版本、链接与更新日志", () => {
    const r = parseRelease({
      tag_name: "v0.1.1",
      html_url: "https://github.com/MGLinkG/KomaBind/releases/tag/v0.1.1",
      body: "修复若干问题",
      published_at: "2026-12-23T01:30:00Z",
    });
    expect(r?.version).toBe("0.1.1");
    expect(r?.notes).toBe("修复若干问题");
  });

  it("缺少必要字段时返回 null", () => {
    expect(parseRelease({ tag_name: "v0.1.1" })).toBeNull();
    expect(parseRelease(null)).toBeNull();
  });
});

describe("更新检测", () => {
  it("发现新版本时返回 available", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          tag_name: "v0.2.0",
          html_url: "https://github.com/MGLinkG/KomaBind/releases/tag/v0.2.0",
          body: "新功能",
          published_at: "2026-12-23T01:30:00Z",
        }),
      }),
    );
    const res = await checkLatestRelease("0.1.1");
    expect(res.state).toBe("available");
    if (res.state === "available") expect(res.release.version).toBe("0.2.0");
    vi.unstubAllGlobals();
  });

  it("已是最新版本时返回 up-to-date", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          tag_name: "v0.1.1",
          html_url: "https://github.com/MGLinkG/KomaBind/releases/tag/v0.1.1",
          body: "",
          published_at: "2026-12-23T01:30:00Z",
        }),
      }),
    );
    expect(await checkLatestRelease("0.1.1")).toEqual({
      state: "up-to-date",
      latest: "0.1.1",
    });
    vi.unstubAllGlobals();
  });

  it("私有仓库或不存在 Release 时给出友好错误", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 404 }));
    const res = await checkLatestRelease("0.1.1");
    expect(res.state).toBe("error");
    if (res.state === "error") expect(res.message).toContain("私有");
    vi.unstubAllGlobals();
  });
});
