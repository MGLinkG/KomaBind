import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { setLanguagePref } from "@/i18n";
import StartupUpdateDialog from "./StartupUpdateDialog";
import type { UpdateInfo, UpdateState } from "@/lib/updater";

const noop = () => {};
const CJK = /[\u4e00-\u9fff]/;

/** SSR 会转义单引号与 &，断言前还原以便直接比对译文。 */
const plain = (html: string) =>
  html.replaceAll("&#x27;", "'").replaceAll("&amp;", "&");

const info: UpdateInfo = {
  version: "0.2.0",
  currentVersion: "0.1.7",
  date: "2026-12-24T12:00:00.000Z",
  body: "## 新增\n- 启动更新提示弹窗",
};

const infoEn: UpdateInfo = {
  ...info,
  body: "## Added\n- Startup update dialog",
};

function render(
  state: UpdateState,
  open = true,
  taskCount = 0,
): string {
  return plain(
    renderToStaticMarkup(
      <StartupUpdateDialog
        open={open}
        state={state}
        taskCount={taskCount}
        onInstall={noop}
        onRelaunch={noop}
        onLater={noop}
        onOpenSettings={noop}
        onOpenReleases={noop}
      />,
    ),
  );
}

beforeEach(() => {
  setLanguagePref("zh");
});

describe("启动更新提示弹窗", () => {
  it("发现新版本：展示版本信息、更新说明与立即更新/稍后/详情操作", () => {
    const html = render({ status: "available", info });
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="startup-update-title"');
    expect(html).toContain('class="startup-update-overlay"');
    expect(html).toContain("KomaBind · v0.2.0");
    expect(html).toContain("发现新版本 v0.2.0");
    expect(html).toContain("当前版本 v0.1.7");
    expect(html).toContain("发布于");
    expect(html).toContain("## 新增");
    expect(html).toContain("- 启动更新提示弹窗");
    expect(html).toContain("下载完成后会自动校验签名并安装，完成后由你决定何时重启。");
    expect(html).toContain("立即更新");
    expect(html).toContain("稍后");
    expect(html).toContain("查看更新详情");
    expect(html).toContain('aria-label="关闭"');
  });

  it("关闭状态或无版本信息时不渲染任何内容", () => {
    expect(render({ status: "available", info }, false)).toBe("");
    expect(render({ status: "error", message: "网络错误" })).toBe("");
    expect(render({ status: "idle" })).toBe("");
  });

  it("下载中：展示进度条与后台下载，不显示立即更新；安装中不显示进度条", () => {
    const downloading: UpdateState = {
      status: "downloading",
      info,
      downloaded: 5 * 1024 * 1024,
      total: 10 * 1024 * 1024,
      installing: false,
    };
    const html = render(downloading);
    expect(html).toContain("正在下载 v0.2.0…");
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="50"');
    expect(html).toContain("5.0 MB / 10.0 MB（50%）");
    expect(html).toContain("后台下载");
    expect(html).not.toContain("立即更新");

    const installing = render({ ...downloading, installing: true });
    expect(installing).toContain("正在安装更新…");
    expect(installing).not.toContain('role="progressbar"');
  });

  it("安装完成：提示重启并提供立即重启/稍后；有未导出任务时展示确认说明", () => {
    const html = render({ status: "ready", info }, true, 2);
    expect(html).toContain("✓ 更新已安装，重启后生效");
    expect(html).toContain("v0.2.0 已替换当前版本，当前运行的仍是旧版本。");
    expect(html).toContain("立即重启");
    expect(html).toContain("稍后");
    expect(html).toContain("重启前会再次确认，避免丢失当前任务");

    const noTasks = render({ status: "ready", info }, true, 0);
    expect(noTasks).not.toContain("重启前会再次确认，避免丢失当前任务");
  });

  it("安装失败：展示本地化错误、重试与手动下载入口", () => {
    const html = render({
      status: "error",
      message: "无法获取更新，请检查网络连接后重试。",
      info,
    });
    expect(html).toContain("更新安装失败");
    expect(html).toContain("无法获取更新，请检查网络连接后重试。");
    expect(html).toContain("重试下载安装");
    expect(html).toContain("打开发布页手动下载 ↗");
    expect(html).toContain("稍后");
    // 失败时不再展示更新说明，避免与错误信息抢占空间
    expect(html).not.toContain("## 新增");
  });

  it("英文界面无中文残留，操作与说明完整翻译", () => {
    setLanguagePref("en");
    const html = render({ status: "available", info: infoEn });
    expect(html).toContain("New version v0.2.0 available");
    expect(html).toContain("Current version v0.1.7");
    expect(html).toContain("Update now");
    expect(html).toContain("Later");
    expect(html).toContain("View update details");
    expect(html).toContain("you decide when to restart");
    expect(html).not.toMatch(CJK);

    const downloading = render({
      status: "downloading",
      info: infoEn,
      downloaded: 1024,
      installing: false,
    });
    expect(downloading).toContain("Download in background");
    expect(downloading).not.toMatch(CJK);
  });

  it("其他语言随语言切换", () => {
    setLanguagePref("zh-hant");
    expect(render({ status: "available", info })).toContain("查看更新詳情");

    setLanguagePref("ja");
    expect(render({ status: "available", info })).toContain("今すぐ更新");

    setLanguagePref("ko");
    expect(render({ status: "available", info })).toContain("지금 업데이트");

    setLanguagePref("fr");
    expect(render({ status: "available", info })).toContain("Plus tard");

    setLanguagePref("de");
    expect(render({ status: "available", info })).toContain("Jetzt aktualisieren");

    setLanguagePref("es");
    expect(render({ status: "available", info })).toContain("Más tarde");
  });

  it("App 在每次启动静默检测后展示弹窗，并等待欢迎弹窗关闭；顶部横幅已由弹窗替代", () => {
    const files = import.meta.glob("../App.tsx", {
      query: "?raw",
      import: "default",
      eager: true,
    }) as Record<string, string>;
    const source = files["../App.tsx"];
    expect(source).toContain("shouldAutoCheckUpdates(import.meta.env.DEV)");
    expect(source).toContain("void checkSilently()");
    expect(source).toContain("<StartupUpdateDialog");
    expect(source).toContain("open={startupPromptVisible && !welcomeOpen}");
    expect(source).toContain("onLater={dismissStartupPrompt}");
    expect(source).not.toContain("update-banner");
  });
});
