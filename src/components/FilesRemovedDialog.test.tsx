import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import FilesRemovedDialog from "./FilesRemovedDialog";
import { setLanguagePref } from "@/i18n";

const noop = () => {};
const CJK = /[\u4e00-\u9fff]/;

/** SSR 会转义单引号与 &，断言前还原以便直接比对译文。 */
const plain = (html: string) =>
  html.replaceAll("&#x27;", "'").replaceAll("&amp;", "&");

function render(open = true, seconds = 4): string {
  return plain(
    renderToStaticMarkup(
      <FilesRemovedDialog open={open} autoQuitSeconds={seconds} onQuit={noop} />,
    ),
  );
}

beforeEach(() => {
  setLanguagePref("zh");
});

describe("程序文件被删除提示弹窗", () => {
  it("中文界面：展示不可关闭的说明、倒计时与立即退出按钮", () => {
    const html = render();
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="files-removed-title"');
    expect(html).toContain('class="exit-overlay files-removed-overlay"');
    expect(html).toContain("程序文件已被删除");
    expect(html).toContain("应用即将自动退出");
    expect(html).toContain("当前未保存的任务与编辑将丢失");
    expect(html).toContain("重新安装 KomaBind");
    expect(html).toContain("4 秒后自动退出");
    expect(html).toContain("立即退出");
    // 不可取消：没有取消按钮、没有记住选择、没有关闭按钮
    expect(html).not.toContain("exit-remember");
    expect(html).not.toContain("type=\"checkbox\"");
    expect(html).not.toContain(">取消<");
  });

  it("关闭状态不渲染任何内容", () => {
    expect(render(false)).toBe("");
  });

  it("倒计时秒数可配置", () => {
    expect(render(true, 7)).toContain("7 秒后自动退出");
  });

  it("英文界面无中文残留，按钮与提示完整翻译", () => {
    setLanguagePref("en");
    const html = render();
    expect(html).toContain("Application files were removed");
    expect(html).toContain("will quit automatically");
    expect(html).toContain("Quitting automatically in 4s");
    expect(html).toContain("Quit now");
    expect(html).not.toMatch(CJK);
  });

  it("其他语言随语言切换", () => {
    setLanguagePref("zh-hant");
    expect(render()).toContain("程式檔案已被刪除");
    setLanguagePref("ja");
    expect(render()).toContain("プログラムファイルが削除されました");
    setLanguagePref("ko");
    expect(render()).toContain("프로그램 파일이 삭제되었습니다");
    setLanguagePref("fr");
    expect(render()).toContain("Fichiers de l'application supprimés");
    setLanguagePref("de");
    expect(render()).toContain("Programmdateien wurden entfernt");
    setLanguagePref("es");
    expect(render()).toContain("Se eliminaron los archivos del programa");
  });
});
