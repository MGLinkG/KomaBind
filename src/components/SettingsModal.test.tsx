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
const plain = (html: string) => html.replaceAll("&#x27;", "'");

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
      onInstallUpdate={noop}
      onRelaunch={noop}
      taskCount={0}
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
      onInstallUpdate={noop}
      onRelaunch={noop}
      taskCount={0}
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

function renderMore(scope: "book" | "group" = "book"): string {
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
      onInstallUpdate={noop}
      onRelaunch={noop}
      taskCount={0}
      onOpenReleases={noop}
      onOpenRepo={noop}
      onOpenDisclaimer={noop}
      chapterViewerScope={scope}
      onChapterViewerScopeChange={noop}
    />,
  ));
}

describe("设置 · 更多选项页的分话视图大图翻页范围", () => {
  it("中文界面：提供整本页序与仅当前组内两个选项，默认整本页序高亮", () => {
    const html = renderMore("book");
    expect(html).toContain("更多选项");
    expect(html).toContain("分话视图大图翻页范围");
    expect(html).toContain("整本页序");
    expect(html).toContain("仅当前组内");
    expect(html).toMatch(/class="active"[^>]*aria-pressed="true"[^>]*>整本页序</);
    expect(html).not.toMatch(/class="active"[^>]*>仅当前组内</);
  });

  it("选择仅当前组内时对应按钮高亮", () => {
    const html = renderMore("group");
    expect(html).toMatch(/class="active"[^>]*aria-pressed="true"[^>]*>仅当前组内</);
    expect(html).not.toMatch(/class="active"[^>]*>整本页序</);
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
