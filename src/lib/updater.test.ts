import { beforeEach, describe, expect, it } from "vitest";
import { setLanguagePref } from "@/i18n";
import {
  describeUpdateError,
  downloadPercent,
  formatDownloadProgress,
  formatUpdateSize,
  isStartupPromptVisible,
  isUpdateInProgressStatus,
  shouldAutoCheckUpdates,
  type UpdateState,
} from "./updater";

// 以下断言基于中文界面文案；英文行为在 src/i18n/i18n.test.ts 中覆盖。
beforeEach(() => {
  setLanguagePref("zh");
});

describe("下载进度计算", () => {
  it("总大小已知时返回向下取整的百分比并夹紧到 0–100", () => {
    expect(downloadPercent(0, 1000)).toBe(0);
    expect(downloadPercent(275, 1000)).toBe(27);
    expect(downloadPercent(1000, 1000)).toBe(100);
    expect(downloadPercent(1500, 1000)).toBe(100);
    expect(downloadPercent(-10, 1000)).toBe(0);
  });

  it("总大小未知或非法时返回 null", () => {
    expect(downloadPercent(500)).toBeNull();
    expect(downloadPercent(500, 0)).toBeNull();
    expect(downloadPercent(500, Number.NaN)).toBeNull();
  });
});

describe("字节与进度文案", () => {
  it("按 1024 进制格式化字节", () => {
    expect(formatUpdateSize(0)).toBe("0 B");
    expect(formatUpdateSize(512)).toBe("512 B");
    expect(formatUpdateSize(1536)).toBe("1.5 KB");
    expect(formatUpdateSize(12.3 * 1024 * 1024)).toBe("12.3 MB");
    expect(formatUpdateSize(1024 * 1024 * 1024)).toBe("1.0 GB");
  });

  it("进度文案包含已下载/总大小与百分比；未知总大小时只显示已下载", () => {
    const text = formatDownloadProgress(5 * 1024 * 1024, 10 * 1024 * 1024);
    expect(text).toBe("5.0 MB / 10.0 MB（50%）");
    expect(formatDownloadProgress(1024)).toBe("已下载 1.0 KB");
  });
});

describe("更新错误中文化", () => {
  it("签名校验失败给出签名提示", () => {
    const msg = describeUpdateError(new Error("Invalid signature for update"));
    expect(msg).toContain("签名校验失败");
  });

  it("权限不足提示检查应用位置", () => {
    const msg = describeUpdateError(new Error("Permission denied (os error 13)"));
    expect(msg).toContain("权限");
    expect(msg).toContain("应用程序");
  });

  it("网络错误提示检查网络", () => {
    expect(describeUpdateError(new Error("error sending request for url"))).toContain("网络");
    expect(describeUpdateError(new Error("operation timed out"))).toContain("网络");
  });

  it("更新清单缺失或状态码异常时提示更新清单无效", () => {
    const msg = describeUpdateError(new Error("Could not fetch a valid release JSON"));
    expect(msg).toContain("更新清单");
    expect(msg).toContain("Releases");
    expect(describeUpdateError(new Error("HTTP status code 404"))).toContain("更新清单");
  });

  it("未知错误保留摘要并带前缀", () => {
    const msg = describeUpdateError(new Error("boom"));
    expect(msg).toBe("更新失败：boom");
    expect(describeUpdateError("")).toBe("更新失败，请稍后重试。");
  });
});

describe("启动更新检测与提示弹窗状态", () => {
  const info = {
    version: "0.2.0",
    currentVersion: "0.1.7",
    date: "2026-12-24T00:00:00Z",
    body: "## 新增\n- 启动更新提示弹窗",
  };

  it("正式版每次启动自动检查，开发模式跳过", () => {
    expect(shouldAutoCheckUpdates(false)).toBe(true);
    expect(shouldAutoCheckUpdates(true)).toBe(false);
  });

  it("仅启动静默检测触发的可用更新展示弹窗，并在下载/已下载/安装/失败时保持展示", () => {
    const cases: [UpdateState, boolean][] = [
      [{ status: "idle" }, false],
      [{ status: "checking" }, false],
      [{ status: "uptodate" }, false],
      [{ status: "available", info }, true],
      [{ status: "downloading", info, downloaded: 10, total: 100 }, true],
      [{ status: "downloaded", info }, true],
      [{ status: "installing", info }, true],
      [{ status: "ready", info }, true],
      [{ status: "error", message: "网络错误", info }, true],
      [{ status: "error", message: "网络错误" }, false],
    ];
    for (const [state, expected] of cases) {
      expect(isStartupPromptVisible("prompting", state), state.status).toBe(expected);
      expect(isStartupPromptVisible("none", state), state.status).toBe(false);
      expect(isStartupPromptVisible("dismissed", state), state.status).toBe(false);
    }
  });

  it("下载/已下载/安装/待重启阶段视为更新进行中（禁止重新检查覆盖资源）", () => {
    expect(isUpdateInProgressStatus("idle")).toBe(false);
    expect(isUpdateInProgressStatus("checking")).toBe(false);
    expect(isUpdateInProgressStatus("uptodate")).toBe(false);
    expect(isUpdateInProgressStatus("available")).toBe(false);
    expect(isUpdateInProgressStatus("error")).toBe(false);
    expect(isUpdateInProgressStatus("downloading")).toBe(true);
    expect(isUpdateInProgressStatus("downloaded")).toBe(true);
    expect(isUpdateInProgressStatus("installing")).toBe(true);
    expect(isUpdateInProgressStatus("ready")).toBe(true);
  });
});
