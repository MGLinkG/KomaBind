import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import NameConflictDialog from "./NameConflictDialog";
import { setLanguagePref } from "@/i18n";

const dialogSource = import.meta.glob("./NameConflictDialog.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const noop = () => {};

function render(kind: "task" | "chapter", existing: string[]): string {
  return renderToStaticMarkup(
    <NameConflictDialog
      kind={kind}
      initialName="第一话"
      existingNames={existing}
      onCancel={noop}
      onConfirm={noop}
    />,
  );
}

describe("重名冲突弹窗", () => {
  beforeEach(() => {
    setLanguagePref("zh");
  });

  it("任务重名：提示已存在同名任务，并预览不改名时自动追加的后缀", () => {
    const html = render("task", ["第一话", "第一话 (2)"]);
    expect(html).toContain('role="dialog"');
    expect(html).toContain("任务名称重复");
    expect(html).toContain("已存在同名任务「第一话」，请修改名称。");
    expect(html).toContain("当前名称仍重复，继续后将自动改为「第一话 (3)」。");
    expect(html).toContain("重名比较会忽略首尾空白与大小写。");
    expect(html).toContain('value="第一话"');
    expect(html).toContain("确认");
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>确认<\/button>/);
  });

  it("话重名：标题与说明使用话名文案", () => {
    const html = render("chapter", ["第一话"]);
    expect(html).toContain("话名重复");
    expect(html).toContain("已存在同名话「第一话」，请修改名称。");
    expect(html).toContain("当前名称仍重复，继续后将自动改为「第一话 (2)」。");
  });

  it("Esc 在捕获阶段拦截并阻止冒泡，避免同时关闭下层命名弹窗", () => {
    const src = Object.values(dialogSource)[0] ?? "";
    expect(src).toContain('window.addEventListener("keydown", onKey, true)');
    expect(src).toContain("e.stopImmediatePropagation()");
    expect(src).toContain("uniqueNameWithSuffix(trimmed, existingNames)");
  });

  it("英文界面完整本地化且无中文残留", () => {
    setLanguagePref("en");
    const task = render("task", ["第一话"]);
    expect(task).toContain("Duplicate task title");
    expect(task).toContain("A task titled &quot;第一话&quot; already exists. Please choose another name.");
    expect(task).toContain("This name is still duplicated");
    expect(task).toContain("第一话 (2)");
    expect(task.replaceAll("第一话", "")).not.toMatch(/[\u4e00-\u9fff]/);

    const chapter = render("chapter", ["第一话"]);
    expect(chapter).toContain("Duplicate chapter name");
    expect(chapter.replaceAll("第一话", "")).not.toMatch(/[\u4e00-\u9fff]/);
  });

  it("其余语言（繁中 / 日 / 韩 / 法 / 德 / 西）均使用本地化标题", () => {
    const cases: ["zh-hant" | "ja" | "ko" | "fr" | "de" | "es", string][] = [
      ["zh-hant", "任務名稱重複"],
      ["ja", "タスク名が重複しています"],
      ["ko", "작업 이름 중복"],
      ["fr", "Titre de tâche en double"],
      ["de", "Doppelter Aufgabentitel"],
      ["es", "Título de tarea duplicado"],
    ];
    for (const [lang, expected] of cases) {
      setLanguagePref(lang);
      expect(render("task", ["第一话"]), lang).toContain(expected);
    }
  });
});
