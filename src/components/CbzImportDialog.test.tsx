import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CbzImportPreviewDialog, CbzOverwriteDialog } from "./CbzImportDialog";
import { setLanguagePref } from "@/i18n";
import type { CbzPreview } from "@/lib/api";

const noop = () => {};

function preview(patch: Partial<CbzPreview>): CbzPreview {
  return {
    path: "/books/vol1.cbz",
    name: "vol1",
    ok: true,
    error: null,
    pageCount: 12,
    looseCount: 0,
    groups: [],
    title: "vol1",
    hasComicInfo: false,
    ...patch,
  };
}

beforeEach(() => {
  setLanguagePref("zh");
});

describe("CBZ 导入预览弹窗", () => {
  it("展示每本页数、子文件夹数与 ComicInfo 标记，并汇总页数", () => {
    const previews = [
      preview({
        pageCount: 10,
        groups: [
          { name: "ch1", count: 6 },
          { name: "ch2", count: 4 },
        ],
        hasComicInfo: true,
      }),
      preview({ path: "/books/vol2.cbz", name: "vol2", pageCount: 8 }),
    ];
    const html = renderToStaticMarkup(
      <CbzImportPreviewDialog
        previews={previews}
        mode="create"
        busy={false}
        onCancel={noop}
        onConfirm={noop}
      />,
    );
    expect(html).toContain("导入 CBZ 漫画包");
    expect(html).toContain("已选 2 个 CBZ");
    expect(html).toContain("共 18 页");
    expect(html).toContain("vol1");
    expect(html).toContain("vol2");
    expect(html).toContain("10 页 · 2 个子文件夹 · 含 ComicInfo 元数据");
    expect(html).toContain("8 页");
    // 默认不勾选：按钮显示只导入本数与页数
    expect(html).toContain("导入 2 本（18 页）");
    expect(html).not.toContain("新建 2 话");
    // 有子文件夹：复选框可用
    expect(html).toContain("每个子文件夹建一话");
    expect(html).toContain(
      "识别到 2 个子文件夹，将各新建一话（默认话名）；根目录散图归入未分组。",
    );
    expect(html).not.toMatch(/<input[^>]*type="checkbox"[^>]*disabled=""/);
    expect(html).toContain(
      "CBZ 内的图片会解压到应用缓存目录后再导入，原 CBZ 保持不变；导入后可拖拽排序、改名、裁剪或删除。",
    );
  });

  it("追加模式显示「从 CBZ 添加」与页数按钮，无子文件夹时禁用勾选", () => {
    const html = renderToStaticMarkup(
      <CbzImportPreviewDialog
        previews={[preview({ pageCount: 5 })]}
        mode="append"
        busy={false}
        onCancel={noop}
        onConfirm={noop}
      />,
    );
    expect(html).toContain("从 CBZ 添加");
    expect(html).toContain("已选 1 个 CBZ");
    expect(html).toContain("添加 5 页");
    expect(html).not.toContain("添加 5 页并新建");
    expect(html).toContain("所选 CBZ 包内没有子文件夹，全部图片归入未分组。");
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*disabled=""/);
    expect(html).toContain("新图片追加到当前任务末尾；已在任务中的图片会自动跳过。");
  });

  it("展示读取失败原因；全部失败时禁用确认按钮", () => {
    const html = renderToStaticMarkup(
      <CbzImportPreviewDialog
        previews={[
          preview({
            ok: false,
            error: "CBZ 已加密，无法导入",
            pageCount: 0,
            title: "",
          }),
        ]}
        mode="create"
        busy={false}
        onCancel={noop}
        onConfirm={noop}
      />,
    );
    expect(html).toContain("0 页 · 1 个无法导入");
    expect(html).toContain("CBZ 已加密，无法导入");
    expect(html).toContain("导入 0 本（0 页）");
    expect(html).toMatch(/<button[^>]*btn btn-primary[^>]*disabled=""/);
  });

  it("部分失败仍可确认导入可导入的本数", () => {
    const html = renderToStaticMarkup(
      <CbzImportPreviewDialog
        previews={[
          preview({ pageCount: 4 }),
          preview({
            path: "/books/bad.cbz",
            name: "bad",
            ok: false,
            error: "CBZ 内没有可导入的图片",
            pageCount: 0,
            title: "",
          }),
        ]}
        mode="create"
        busy={false}
        onCancel={noop}
        onConfirm={noop}
      />,
    );
    expect(html).toContain("4 页 · 1 个无法导入");
    expect(html).toContain("导入 1 本（4 页）");
    expect(html).not.toMatch(/<button[^>]*btn btn-primary[^>]*disabled=""/);
  });

  it("英文界面无中文残留", () => {
    setLanguagePref("en");
    const html = renderToStaticMarkup(
      <CbzImportPreviewDialog
        previews={[
          preview({
            pageCount: 3,
            groups: [{ name: "ch1", count: 3 }],
            hasComicInfo: true,
          }),
        ]}
        mode="create"
        busy={false}
        onCancel={noop}
        onConfirm={noop}
      />,
    );
    expect(html).toContain("Import CBZ archives");
    expect(html).toContain("3 pages");
    expect(html).not.toMatch(/[\u4e00-\u9fff]/);
  });

  it("create 模式逐本展示可编辑书名；序号与同步重命名原文件默认关闭", () => {
    const html = renderToStaticMarkup(
      <CbzImportPreviewDialog
        previews={[
          preview({ path: "/books/one.cbz", name: "one", title: "One" }),
          preview({ path: "/books/two.cbz", name: "two", title: "Two" }),
          preview({
            path: "/books/bad.cbz",
            name: "bad",
            ok: false,
            error: "CBZ 已加密，无法导入",
            pageCount: 0,
            title: "",
          }),
        ]}
        mode="create"
        busy={false}
        onCancel={noop}
        onConfirm={noop}
      />,
    );
    expect(html).toContain("为书名添加序号");
    expect(html).toContain("同步重命名原 CBZ 文件");
    expect(html).toContain("改名为「新书名.cbz」");
    // 两本可导入项带书名输入框（默认值来自预览），失败项不渲染输入框
    expect(html.match(/class="cbz-title-input"/g)).toHaveLength(2);
    expect(html).toContain('value="One"');
    expect(html).toContain('value="Two"');
    expect(html).toContain('aria-label="one 的书名"');
    // 默认不启用序号与重命名：不显示序号设置、前缀与重名策略
    expect(html).not.toContain("起始序号");
    expect(html).not.toContain("重名时");
    expect(html).not.toContain("cbz-title-prefix");
    expect(html).toContain("原 CBZ 保持不变");
  });

  it("append 模式不显示书名编辑、序号与重命名原文件选项", () => {
    const html = renderToStaticMarkup(
      <CbzImportPreviewDialog
        previews={[preview({})]}
        mode="append"
        busy={false}
        onCancel={noop}
        onConfirm={noop}
      />,
    );
    expect(html).not.toContain("cbz-title-input");
    expect(html).not.toContain("为书名添加序号");
    expect(html).not.toContain("同步重命名原 CBZ 文件");
  });

  it("英文界面：书名与序号选项无中文残留", () => {
    setLanguagePref("en");
    const html = renderToStaticMarkup(
      <CbzImportPreviewDialog
        previews={[preview({ title: "One" })]}
        mode="create"
        busy={false}
        onCancel={noop}
        onConfirm={noop}
      />,
    );
    expect(html).toContain("Add numbers to titles");
    expect(html).toContain("Also rename the original CBZ files");
    expect(html).not.toMatch(/[\u4e00-\u9fff]/);
  });
});

describe("覆盖原 CBZ 确认弹窗", () => {
  it("展示原文件路径与不可撤销提示", () => {
    const html = renderToStaticMarkup(
      <CbzOverwriteDialog
        path="/books/vol1.cbz"
        busy={false}
        onCancel={noop}
        onConfirm={noop}
      />,
    );
    expect(html).toContain("覆盖原 CBZ 文件");
    expect(html).toContain("/books/vol1.cbz");
    expect(html).toContain("覆盖后原文件内容会被替换，无法撤销。");
    expect(html).toContain("确认覆盖");
  });

  it("处理中禁用按钮并显示处理中", () => {
    const html = renderToStaticMarkup(
      <CbzOverwriteDialog
        path="/books/vol1.cbz"
        busy
        onCancel={noop}
        onConfirm={noop}
      />,
    );
    expect(html).toContain("处理中…");
    expect(html).not.toContain("确认覆盖");
  });

  it("英文界面无中文残留", () => {
    setLanguagePref("en");
    const html = renderToStaticMarkup(
      <CbzOverwriteDialog
        path="/books/vol1.cbz"
        busy={false}
        onCancel={noop}
        onConfirm={noop}
      />,
    );
    expect(html).toContain("Overwrite original CBZ file");
    expect(html).not.toMatch(/[\u4e00-\u9fff]/);
  });
});
