import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ExitConfirmDialog from "./ExitConfirmDialog";
import { setLanguagePref } from "@/i18n";

const noop = () => {};
const CJK = /[\u4e00-\u9fff]/;

function render(open = true): string {
  return renderToStaticMarkup(
    <ExitConfirmDialog
      open={open}
      taskCount={2}
      onCancel={noop}
      onChoose={noop}
    />,
  );
}

beforeEach(() => {
  setLanguagePref("zh");
});

describe("退出确认弹窗", () => {
  it("中文界面：展示任务数量、托盘提示、记住选择与三个按钮", () => {
    const html = render();
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="exit-dialog-title"');
    expect(html).toContain("退出 KomaBind？");
    expect(html).toContain("仍有 2 个任务尚未打包");
    expect(html).toContain("最小化到托盘");
    expect(html).toContain("点击托盘图标即可恢复");
    expect(html).toContain("记住我的选择");
    expect(html).toContain("取消");
    expect(html).toContain("退出应用");
    expect(html).toContain('type="checkbox"');
    // 默认未勾选记住选择
    expect(html).not.toContain('checked=""');
  });

  it("关闭状态不渲染任何内容", () => {
    expect(render(false)).toBe("");
  });

  it("英文界面无中文残留，按钮与提示完整翻译", () => {
    setLanguagePref("en");
    const html = render();
    expect(html).toContain("Quit KomaBind?");
    expect(html).toContain("2 tasks have not been packed yet");
    expect(html).toContain("Minimize to tray");
    expect(html).toContain("Remember my choice");
    expect(html).toContain("Cancel");
    expect(html).toContain("Quit application");
    expect(html).not.toMatch(CJK);
  });

  it("其他语言随语言切换", () => {
    setLanguagePref("ja");
    expect(render()).toContain("KomaBind を終了しますか？");
    setLanguagePref("fr");
    expect(render()).toContain("Quitter KomaBind");
    setLanguagePref("de");
    expect(render()).toContain("KomaBind beenden?");
  });
});
