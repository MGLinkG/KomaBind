import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import WelcomeDialog from "./WelcomeDialog";
import { setLanguagePref } from "@/i18n";
import {
  GITHUB_DISCLAIMER,
  GITHUB_ISSUES,
  GITHUB_RELEASES,
  GITHUB_REPO,
} from "@/lib/updates";

const noop = () => {};
const CJK = /[\u4e00-\u9fff]/;

/** SSR 会转义单引号与 &，断言前还原以便直接比对译文。 */
const plain = (html: string) =>
  html.replaceAll("&#x27;", "'").replaceAll("&amp;", "&");

function render(open = true): string {
  return plain(
    renderToStaticMarkup(
      <WelcomeDialog
        open={open}
        onClose={noop}
        onOpenIssues={noop}
        onOpenDisclaimer={noop}
      />,
    ),
  );
}

beforeEach(() => {
  setLanguagePref("zh");
});

describe("启动欢迎弹窗", () => {
  it("中文界面：含头像、字标版本、欢迎标题、开源免费声明、反馈与免责入口及页脚", () => {
    const html = render();
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="welcome-title"');
    expect(html).toContain('class="welcome-avatar"');
    expect(html).toContain("KomaBind · v0.1.13");
    expect(html).toContain("欢迎使用 KomaBind");
    expect(html).toContain("开源社区驱动的免费工具");
    expect(html).toContain("请勿将其收费出售");
    expect(html).toContain("不会上传到任何服务器");
    expect(html).toContain("问题反馈与交流");
    expect(html).toContain("GitHub Issues");
    expect(html).toContain("查看完整免责声明 ↗");
    expect(html).toContain("本地处理，不上传你的素材");
    expect(html).toContain("进入应用");
    // 关闭按钮具备无障碍名称
    expect(html).toContain('aria-label="关闭"');
  });

  it("关闭状态不渲染任何内容", () => {
    expect(render(false)).toBe("");
  });

  it("英文界面无中文残留，各入口完整翻译", () => {
    setLanguagePref("en");
    const html = render();
    expect(html).toContain("Welcome to KomaBind");
    expect(html).toContain("KomaBind · v0.1.13");
    expect(html).toContain("open-source community");
    expect(html).toContain("please do not sell it");
    expect(html).toContain("Feedback & discussion");
    expect(html).toContain("GitHub Issues");
    expect(html).toContain("Read the full disclaimer ↗");
    expect(html).toContain("Processed locally — your files are never uploaded");
    expect(html).toContain("Get started");
    expect(html).not.toMatch(CJK);
  });

  it("繁中 / 日 / 韩 / 法 / 德 / 西界面随语言切换", () => {
    setLanguagePref("zh-hant");
    expect(render()).toContain("歡迎使用 KomaBind");
    expect(render()).toContain("進入應用");
    expect(render()).toContain("問題回饋與交流");

    setLanguagePref("ja");
    expect(render()).toContain("KomaBind へようこそ");
    expect(render()).toContain("アプリをはじめる");
    expect(render()).toContain("問題の報告・交流");

    setLanguagePref("ko");
    expect(render()).toContain("KomaBind 사용을 환영합니다");
    expect(render()).toContain("앱 시작하기");
    expect(render()).toContain("피드백 및 소통");

    setLanguagePref("fr");
    expect(render()).toContain("Bienvenue dans KomaBind");
    expect(render()).toContain("Commencer");
    expect(render()).toContain("Retours et échanges");

    setLanguagePref("de");
    expect(render()).toContain("Willkommen bei KomaBind");
    expect(render()).toContain("Loslegen");
    expect(render()).toContain("Feedback & Austausch");

    setLanguagePref("es");
    expect(render()).toContain("Bienvenido a KomaBind");
    expect(render()).toContain("Entrar en la aplicación");
    expect(render()).toContain("Comentarios y contacto");
  });

  it("反馈入口指向仓库 Issues，且 App 仅在内存中保持「每次启动弹出一次」", () => {
    expect(GITHUB_ISSUES).toBe(`${GITHUB_REPO}/issues`);
    const files = import.meta.glob("../App.tsx", {
      query: "?raw",
      import: "default",
      eager: true,
    }) as Record<string, string>;
    const source = files["../App.tsx"];
    expect(source).toContain("const [welcomeOpen, setWelcomeOpen] = useState(true)");
    expect(source).toContain("<WelcomeDialog");
    expect(source).toContain("open={welcomeOpen}");
    expect(source).toContain("onOpenIssues={() => openExternal(GITHUB_ISSUES)}");
    expect(source).toContain("onOpenDisclaimer={() => openExternal(GITHUB_DISCLAIMER)}");
    // 不写入任何持久化偏好：每次启动都会重新弹出
    expect(source).not.toContain("komabind.welcome");
  });

  it("所有外部链接都在 Tauri opener 能力白名单内，避免点击时报 Not allowed to open url", () => {
    const files = import.meta.glob("../../src-tauri/capabilities/default.json", {
      query: "?raw",
      import: "default",
      eager: true,
    }) as Record<string, string>;
    const conf = JSON.parse(files["../../src-tauri/capabilities/default.json"]);
    const opener = conf.permissions.find(
      (p: unknown) =>
        typeof p === "object" &&
        p !== null &&
        (p as { identifier?: string }).identifier === "opener:allow-open-url",
    ) as { allow?: { url?: string }[] } | undefined;
    const allowed = (opener?.allow ?? []).map((a) => a.url);
    expect(allowed).toEqual(
      expect.arrayContaining([
        GITHUB_REPO,
        GITHUB_RELEASES,
        GITHUB_ISSUES,
        GITHUB_DISCLAIMER,
      ]),
    );
  });
});
