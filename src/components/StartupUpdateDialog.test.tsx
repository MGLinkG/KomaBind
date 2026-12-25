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
        onDownload={noop}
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
  it("发现新版本：展示版本信息、更新说明与下载更新/稍后/详情操作", () => {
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
    expect(html).toContain("先下载并校验更新包，不会自动退出；下载完成后可继续处理任务，由你决定何时重启安装。");
    expect(html).toContain("下载更新");
    expect(html).toContain("稍后");
    expect(html).toContain("查看更新详情");
    expect(html).toContain('aria-label="关闭"');
    // 新流程不自动退出，不再出现「立即更新 / 立即重启」诱导
    expect(html).not.toContain("立即更新");
    expect(html).not.toContain("立即重启");
  });

  it("关闭状态或无版本信息时不渲染任何内容", () => {
    expect(render({ status: "available", info }, false)).toBe("");
    expect(render({ status: "error", message: "网络错误" })).toBe("");
    expect(render({ status: "idle" })).toBe("");
  });

  it("下载中：展示进度条与后台下载，可继续处理任务", () => {
    const downloading: UpdateState = {
      status: "downloading",
      info,
      downloaded: 5 * 1024 * 1024,
      total: 10 * 1024 * 1024,
    };
    const html = render(downloading);
    expect(html).toContain("正在下载 v0.2.0…");
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="50"');
    expect(html).toContain("5.0 MB / 10.0 MB（50%）");
    expect(html).toContain("后台下载");
    expect(html).toContain("期间可继续处理任务");
    expect(html).not.toContain("立即更新");
    expect(html).not.toContain("重启并安装");
  });

  it("下载完成：提示已下载并校验、可继续处理任务，由用户决定重启并安装", () => {
    const html = render({ status: "downloaded", info }, true, 2);
    expect(html).toContain("v0.2.0 已下载并校验完成");
    expect(html).toContain("重启并安装");
    expect(html).toContain("稍后");
    expect(html).toContain("查看更新详情");
    expect(html).toContain("先自动保存当前 2 个任务");
    expect(html).not.toContain("立即重启");
    expect(html).not.toContain("会丢失");

    const noTasks = render({ status: "downloaded", info }, true, 0);
    expect(noTasks).toContain("当前任务会自动保存并在重启后恢复");
    expect(noTasks).toContain("重启并安装");
  });

  it("安装中：提示任务已保存，不显示关闭按钮与操作", () => {
    const html = render({ status: "installing", info });
    expect(html).toContain("正在安装更新并重启…");
    expect(html).toContain("当前任务已自动保存，重启完成后会自动恢复；请勿关闭应用或强制退出。");
    expect(html).not.toContain('aria-label="关闭"');
    expect(html).not.toContain("稍后");
    expect(html).not.toContain("重启并安装");
  });

  it("安装完成待重启：提示立即重启并提供稍后；有任务时说明会自动保存", () => {
    const html = render({ status: "ready", info }, true, 2);
    expect(html).toContain("✓ 更新已安装，重启后生效");
    expect(html).toContain("重启前会先保存当前任务，重启后自动恢复。");
    expect(html).toContain("立即重启");
    expect(html).toContain("重启前会自动保存 2 个任务");
    expect(html).toContain("稍后");
    // 不再使用会丢失任务的拦截确认
    expect(html).not.toContain("仍要重启");
    expect(html).not.toContain("会丢失");

    const noTasks = render({ status: "ready", info }, true, 0);
    expect(noTasks).not.toContain("重启前会自动保存");
    expect(noTasks).toContain("立即重启");
  });

  it("下载失败：展示本地化错误与重试下载、手动下载入口", () => {
    const html = render({
      status: "error",
      message: "无法获取更新，请检查网络连接后重试。",
      info,
      stage: "download",
    });
    expect(html).toContain("更新下载失败");
    expect(html).toContain("无法获取更新，请检查网络连接后重试。");
    expect(html).toContain("重试下载");
    expect(html).toContain("打开发布页手动下载 ↗");
    expect(html).toContain("稍后");
    // 失败时不再展示更新说明，避免与错误信息抢占空间
    expect(html).not.toContain("## 新增");
  });

  it("安装 / 重启失败：按阶段展示标题与重试操作", () => {
    const install = render({
      status: "error",
      message: "写入失败",
      info,
      stage: "install",
    });
    expect(install).toContain("更新安装失败");
    expect(install).toContain("重试安装");
    expect(install).not.toContain("重试下载");

    const relaunch = render({
      status: "error",
      message: "重启失败",
      info,
      stage: "relaunch",
    });
    expect(relaunch).toContain("更新已安装，但自动重启失败");
    expect(relaunch).toContain("重试重启");
    expect(relaunch).not.toContain("重试下载");
  });

  it("英文界面无中文残留，操作与说明完整翻译", () => {
    setLanguagePref("en");
    const html = render({ status: "available", info: infoEn });
    expect(html).toContain("New version v0.2.0 available");
    expect(html).toContain("Current version v0.1.7");
    expect(html).toContain("Download update");
    expect(html).toContain("Later");
    expect(html).toContain("View update details");
    expect(html).toContain("until you choose to restart and install");
    expect(html).not.toMatch(CJK);

    const downloading = render({
      status: "downloading",
      info: infoEn,
      downloaded: 1024,
    });
    expect(downloading).toContain("Download in background");
    expect(downloading).not.toMatch(CJK);

    const downloaded = render({ status: "downloaded", info: infoEn }, true, 2);
    expect(downloaded).toContain("v0.2.0 downloaded and verified");
    expect(downloaded).toContain("Restart & install");
    expect(downloaded).toContain("saves the current 2 tasks first");
    expect(downloaded).not.toMatch(CJK);

    const installing = render({ status: "installing", info: infoEn });
    expect(installing).toContain("Installing update and restarting…");
    expect(installing).not.toMatch(CJK);

    const ready = render({ status: "ready", info: infoEn }, true, 2);
    expect(ready).toContain("✓ Update installed; restart to apply");
    expect(ready).toContain("2 tasks will be saved automatically before restarting");
    expect(ready).not.toMatch(CJK);

    const err = render({
      status: "error",
      message: "Network error",
      info: infoEn,
      stage: "install",
    });
    expect(err).toContain("Retry install");
    expect(err).not.toMatch(CJK);
  });

  it("其他语言随语言切换", () => {
    setLanguagePref("zh-hant");
    expect(render({ status: "available", info })).toContain("下載更新");
    expect(render({ status: "downloaded", info })).toContain("重啟並安裝");

    setLanguagePref("ja");
    expect(render({ status: "available", info })).toContain("更新をダウンロード");
    expect(render({ status: "downloaded", info })).toContain("再起動してインストール");

    setLanguagePref("ko");
    expect(render({ status: "available", info })).toContain("업데이트 다운로드");
    expect(render({ status: "downloaded", info })).toContain("재시작 및 설치");

    setLanguagePref("fr");
    expect(render({ status: "available", info })).toContain("Télécharger la mise à jour");
    expect(render({ status: "downloaded", info })).toContain("Redémarrer et installer");

    setLanguagePref("de");
    expect(render({ status: "available", info })).toContain("Update herunterladen");
    expect(render({ status: "downloaded", info })).toContain("Neu starten und installieren");

    setLanguagePref("es");
    expect(render({ status: "available", info })).toContain("Descargar actualización");
    expect(render({ status: "downloaded", info })).toContain("Reiniciar e instalar");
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
