import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import SettingsModal from "./SettingsModal";
import { setLanguagePref } from "@/i18n";
import type { AppearanceState } from "@/lib/appearance";
import { DEFAULT_CHAPTER_VIEWER_SCOPE } from "@/lib/chapterViewerScope";
import type { CloseAction } from "@/lib/closeBehavior";
import type { UpdateState } from "@/lib/updater";
import { GITHUB_DISCLAIMER } from "@/lib/updates";

const noop = () => {};
const appearance: AppearanceState = {
  mode: "system",
  pureBlack: false,
  accent: "violet",
  density: "standard",
  motion: "standard",
  resolved: "light",
  setMode: noop,
  setPureBlack: noop,
  setAccent: noop,
  setDensity: noop,
  setMotion: noop,
  reset: noop,
};
const updateState: UpdateState = { status: "idle" };

/** SSR 会把单引号转义为 &#x27;，断言前还原以便直接比对译文。 */
const plain = (html: string) =>
  html.replaceAll("&#x27;", "'").replaceAll("&amp;", "&");

function renderAbout(): string {
  return plain(renderToStaticMarkup(
    <SettingsModal
      open
      initialPage="about"
      onClose={noop}
      appearance={appearance}
      renderLimit={0}
      onRenderLimitChange={noop}
      closeAction="ask"
      onCloseActionChange={noop}
      updateState={updateState}
      onCheckUpdate={noop}
      onDownloadUpdate={noop}
      onInstallUpdate={noop}
      onRelaunch={noop}
      taskCount={0}
      workspaceAutoSave
      onWorkspaceAutoSaveChange={noop}
      workspaceSavedAt={null}
      onClearSavedWorkspace={noop}
      onOpenReleases={noop}
      onOpenRepo={noop}
      onOpenDisclaimer={noop}
      chapterViewerScope={DEFAULT_CHAPTER_VIEWER_SCOPE}
      onChapterViewerScopeChange={noop}
    />,
  ));
}

function renderGeneral(closeAction: CloseAction = "ask"): string {
  return plain(renderToStaticMarkup(
    <SettingsModal
      open
      initialPage="general"
      onClose={noop}
      appearance={appearance}
      renderLimit={0}
      onRenderLimitChange={noop}
      closeAction={closeAction}
      onCloseActionChange={noop}
      updateState={updateState}
      onCheckUpdate={noop}
      onDownloadUpdate={noop}
      onInstallUpdate={noop}
      onRelaunch={noop}
      taskCount={0}
      workspaceAutoSave
      onWorkspaceAutoSaveChange={noop}
      workspaceSavedAt={null}
      onClearSavedWorkspace={noop}
      onOpenReleases={noop}
      onOpenRepo={noop}
      onOpenDisclaimer={noop}
      chapterViewerScope={DEFAULT_CHAPTER_VIEWER_SCOPE}
      onChapterViewerScopeChange={noop}
    />,
  ));
}

beforeEach(() => {
  setLanguagePref("zh");
});

describe("设置 · 关于页的免责说明与第三方软件声明", () => {
  it("中文界面展示双栏免责与版权声明，含三组可展开的第三方分类", () => {
    const html = renderAbout();
    expect(html).toContain("本地处理，尊重版权");
    expect(html).toContain("用户需确保输入素材拥有合法处理、修改、导出和发布权限");
    expect(html).toContain("本页面不构成法律意见");
    expect(html).toContain("查看完整免责声明 ↗");
    expect(html).toContain("在浏览器打开完整免责声明");
    expect(html).toContain("第三方软件声明");
    expect(html).toContain("感谢支持 KomaBind 的开源项目及其贡献者");
    expect(html).toContain("随包 THIRD-PARTY-LICENSES.md");
    // 三组折叠分类与代表性依赖
    expect(html).toContain("<details");
    for (const label of ["界面与交互", "图片解码与 CBZ 打包", "桌面框架与插件"]) {
      expect(html).toContain(label);
    }
    expect(html).toContain("React · react-dom · i18next");
    expect(html).toContain("image · zip · natord · walkdir");
    expect(html).toContain("Tauri 2 · tauri-plugin-* · serde");
  });

  it("英文界面无中文残留，且免责与版权声明完整翻译", () => {
    setLanguagePref("en");
    const html = renderAbout();
    expect(html).toContain("Local processing, copyright respected");
    expect(html).toContain("legally obtained");
    expect(html).toContain("this page does not constitute legal advice");
    expect(html).toContain("Read the full disclaimer ↗");
    expect(html).toContain("Third-party software notices");
    expect(html).toContain("UI and interaction");
    expect(html).toContain("Image decoding and CBZ packing");
    expect(html).toContain("Desktop framework and plugins");
    expect(html).toContain("THIRD-PARTY-LICENSES.md");
    expect(html).not.toMatch(/[\u4e00-\u9fff]/);
  });

  it("其他语言下两栏标题与免责入口随语言切换", () => {
    setLanguagePref("ja");
    const ja = renderAbout();
    expect(ja).toContain("ローカル処理で著作権を尊重");
    expect(ja).toContain("サードパーティソフトウェアの声明");
    expect(ja).toContain("免責事項の全文を見る ↗");

    setLanguagePref("fr");
    const fr = renderAbout();
    expect(fr).toContain("Traitement local, droits d'auteur respectés");
    expect(fr).toContain("Avis sur les logiciels tiers");
    expect(fr).toContain("Voir l'intégralité de la clause de non-responsabilité ↗");
  });

  it("完整免责声明链接指向仓库文档，且随包附带中英免责声明", () => {
    expect(GITHUB_DISCLAIMER).toBe(
      "https://github.com/MGLinkG/KomaBind/blob/main/DISCLAIMER.md",
    );
    const confs = import.meta.glob("../../src-tauri/tauri.conf.json", {
      query: "?raw",
      import: "default",
      eager: true,
    }) as Record<string, string>;
    const conf = JSON.parse(confs["../../src-tauri/tauri.conf.json"]);
    expect(conf.bundle.resources["../DISCLAIMER.md"]).toBe("licenses/DISCLAIMER.md");
    expect(conf.bundle.resources["../THIRD-PARTY-LICENSES.md"]).toBe(
      "licenses/THIRD-PARTY-LICENSES.md",
    );
  });
});

describe("设置 · 常规页的关闭行为", () => {
  it("中文界面：提供三种关闭行为选项，并展示系统托盘说明", () => {
    const html = renderGeneral();
    expect(html).toContain("关闭主窗口时");
    expect(html).toContain("每次询问");
    expect(html).toContain("最小化到托盘");
    expect(html).toContain("直接退出");
    expect(html).toContain("系统托盘");
    expect(html).toContain("有未打包任务时按此设置执行");
    // 当前为「每次询问」：对应按钮处于选中态
    expect(html).toMatch(/class="active"[^>]*>每次询问</);
  });

  it("当前偏好为最小化到托盘时，对应选项高亮", () => {
    const html = renderGeneral("tray");
    expect(html).toMatch(/class="active"[^>]*>最小化到托盘</);
    expect(html).not.toMatch(/class="active"[^>]*>每次询问</);
  });

  it("英文界面无中文残留，关闭行为选项完整翻译", () => {
    setLanguagePref("en");
    const html = renderGeneral("ask");
    expect(html).toContain("Default close behavior");
    expect(html).toContain("Ask every time");
    expect(html).toContain("Minimize to tray");
    expect(html).toContain("Quit directly");
    expect(html).toContain("System tray");
    expect(html).not.toMatch(/[\u4e00-\u9fff]/);
  });
});

function renderMore(
  scope: "book" | "group" = DEFAULT_CHAPTER_VIEWER_SCOPE,
): string {
  return plain(renderToStaticMarkup(
    <SettingsModal
      open
      initialPage="more"
      onClose={noop}
      appearance={appearance}
      renderLimit={0}
      onRenderLimitChange={noop}
      closeAction="ask"
      onCloseActionChange={noop}
      updateState={updateState}
      onCheckUpdate={noop}
      onDownloadUpdate={noop}
      onInstallUpdate={noop}
      onRelaunch={noop}
      taskCount={0}
      workspaceAutoSave
      onWorkspaceAutoSaveChange={noop}
      workspaceSavedAt={null}
      onClearSavedWorkspace={noop}
      onOpenReleases={noop}
      onOpenRepo={noop}
      onOpenDisclaimer={noop}
      chapterViewerScope={scope}
      onChapterViewerScopeChange={noop}
    />,
  ));
}

describe("设置 · 更多选项页的分话视图大图翻页范围", () => {
  it("中文界面：提供整本页序与仅当前组内两个选项，默认仅当前组内高亮", () => {
    expect(DEFAULT_CHAPTER_VIEWER_SCOPE).toBe("group");
    const html = renderMore();
    expect(html).toContain("更多选项");
    expect(html).toContain("分话视图大图翻页范围");
    expect(html).toContain("整本页序");
    expect(html).toContain("仅当前组内");
    expect(html).toMatch(/class="active"[^>]*aria-pressed="true"[^>]*>仅当前组内</);
    expect(html).not.toMatch(/class="active"[^>]*>整本页序</);
  });

  it("显式选择整本页序时对应按钮高亮", () => {
    const html = renderMore("book");
    expect(html).toMatch(/class="active"[^>]*aria-pressed="true"[^>]*>整本页序</);
    expect(html).not.toMatch(/class="active"[^>]*>仅当前组内</);
  });

  it("英文界面无中文残留，选项与说明完整翻译", () => {
    setLanguagePref("en");
    const html = renderMore("group");
    expect(html).toContain("More options");
    expect(html).toContain("Page-turning range in the chapters view viewer");
    expect(html).toContain("Whole-book page order");
    expect(html).toContain("Current group only");
    expect(html).not.toMatch(/[\u4e00-\u9fff]/);
  });
});

function renderGeneralWithWorkspace(opts: {
  autoSave: boolean;
  savedAt: number | null;
}): string {
  return plain(renderToStaticMarkup(
    <SettingsModal
      open
      initialPage="general"
      onClose={noop}
      appearance={appearance}
      renderLimit={0}
      onRenderLimitChange={noop}
      closeAction="ask"
      onCloseActionChange={noop}
      updateState={updateState}
      onCheckUpdate={noop}
      onDownloadUpdate={noop}
      onInstallUpdate={noop}
      onRelaunch={noop}
      taskCount={0}
      workspaceAutoSave={opts.autoSave}
      onWorkspaceAutoSaveChange={noop}
      workspaceSavedAt={opts.savedAt}
      onClearSavedWorkspace={noop}
      onOpenReleases={noop}
      onOpenRepo={noop}
      onOpenDisclaimer={noop}
      chapterViewerScope={DEFAULT_CHAPTER_VIEWER_SCOPE}
      onChapterViewerScopeChange={noop}
    />,
  ));
}

function renderUpdate(state: UpdateState, taskCount = 0): string {
  return plain(renderToStaticMarkup(
    <SettingsModal
      open
      initialPage="update"
      onClose={noop}
      appearance={appearance}
      renderLimit={0}
      onRenderLimitChange={noop}
      closeAction="ask"
      onCloseActionChange={noop}
      updateState={state}
      onCheckUpdate={noop}
      onDownloadUpdate={noop}
      onInstallUpdate={noop}
      onRelaunch={noop}
      taskCount={taskCount}
      workspaceAutoSave
      onWorkspaceAutoSaveChange={noop}
      workspaceSavedAt={null}
      onClearSavedWorkspace={noop}
      onOpenReleases={noop}
      onOpenRepo={noop}
      onOpenDisclaimer={noop}
      chapterViewerScope={DEFAULT_CHAPTER_VIEWER_SCOPE}
      onChapterViewerScopeChange={noop}
    />,
  ));
}

describe("设置 · 常规页的任务自动保存", () => {
  it("中文界面：展示自动保存开关、最近保存时间与清空入口", () => {
    const html = renderGeneralWithWorkspace({ autoSave: true, savedAt: 1_700_000_000_000 });
    expect(html).toContain("任务自动保存");
    expect(html).toContain("自动保存当前任务");
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain("已保存的任务快照");
    expect(html).toContain("最近保存于");
    expect(html).toContain("清空已保存任务");
    expect(html).toContain("不会上传");
  });

  it("关闭自动保存或尚无快照时显示未保存说明", () => {
    const off = renderGeneralWithWorkspace({ autoSave: false, savedAt: null });
    expect(off).toContain('aria-checked="false"');
    expect(off).toContain("当前没有已保存的任务快照。");
    // 无快照时「清空已保存任务」禁用
    expect(off).toMatch(/disabled="">清空已保存任务/);
  });

  it("英文界面无中文残留，自动保存文案完整翻译", () => {
    setLanguagePref("en");
    const html = renderGeneralWithWorkspace({ autoSave: true, savedAt: 1_700_000_000_000 });
    expect(html).toContain("Task auto-save");
    expect(html).toContain("Auto-save current tasks");
    expect(html).toContain("Saved task snapshot");
    expect(html).toContain("Clear saved tasks");
    expect(html).not.toMatch(/[\u4e00-\u9fff]/);
  });
});

describe("设置 · 更新页的新流程与状态", () => {
  const info = {
    version: "0.2.0",
    currentVersion: "0.1.10",
    date: "2026-12-24T12:00:00.000Z",
    body: "## 新增\n- 测试",
  };

  it("可用：提供下载更新，不自动安装退出", () => {
    const html = renderUpdate({ status: "available", info });
    expect(html).toContain("发现新版本 v0.2.0");
    expect(html).toContain("下载更新");
    expect(html).not.toContain("下载并安装");
    expect(html).toContain("不会自动退出");
  });

  it("下载中 / 已下载 / 安装中：展示进度与下一步操作", () => {
    const downloading = renderUpdate({
      status: "downloading",
      info,
      downloaded: 5 * 1024 * 1024,
      total: 10 * 1024 * 1024,
    });
    expect(downloading).toContain("正在下载 v0.2.0…");
    expect(downloading).toContain("5.0 MB / 10.0 MB（50%）");
    expect(downloading).toContain("期间可继续处理任务");

    const downloaded = renderUpdate({ status: "downloaded", info }, 2);
    expect(downloaded).toContain("✓ 更新包已下载并校验完成");
    expect(downloaded).toContain("重启并安装");
    expect(downloaded).toContain("当前 2 个任务");

    const installing = renderUpdate({ status: "installing", info });
    expect(installing).toContain("正在安装更新并重启…");
    expect(installing).toContain("当前任务已自动保存");
  });

  it("已安装待重启：直接立即重启，不再弹出丢失任务确认", () => {
    const html = renderUpdate({ status: "ready", info }, 2);
    expect(html).toContain("✓ 更新已安装，重启后生效");
    expect(html).toContain("立即重启");
    expect(html).toContain("重启前会自动保存 2 个任务");
    expect(html).not.toContain("仍要重启");
    expect(html).not.toContain("会丢失");
  });

  it("失败按阶段展示标题与重试按钮", () => {
    const download = renderUpdate({
      status: "error",
      message: "网络错误",
      info,
      stage: "download",
    });
    expect(download).toContain("更新下载失败");
    expect(download).toContain("重试下载");

    const install = renderUpdate({
      status: "error",
      message: "写入失败",
      info,
      stage: "install",
    });
    expect(install).toContain("更新安装失败");
    expect(install).toContain("重试安装");

    const relaunch = renderUpdate({
      status: "error",
      message: "重启失败",
      info,
      stage: "relaunch",
    });
    expect(relaunch).toContain("更新已安装，但自动重启失败");
    expect(relaunch).toContain("重试重启");
  });

  it("英文界面无中文残留", () => {
    setLanguagePref("en");
    const html = renderUpdate({ status: "downloaded", info }, 2);
    expect(html).toContain("Update downloaded and verified");
    expect(html).toContain("Restart & install");
    expect(html).not.toMatch(/[\u4e00-\u9fff]/);
  });
});
