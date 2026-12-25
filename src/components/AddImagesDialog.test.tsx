import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AddSourceDialog, FolderAddPreviewDialog } from "./AddImagesDialog";
import { setLanguagePref, translate } from "@/i18n";
import type { FolderImport } from "@/lib/api";
import type { PageImage } from "@/types";

const noop = () => {};

const page = (path: string): PageImage => ({
  path,
  filename: path.split("/").pop() ?? path,
});

function folder(
  name: string,
  loosePaths: string[],
  groups: { name: string; paths: string[] }[] = [],
): FolderImport {
  const groupObjs = groups.map((g) => ({
    name: g.name,
    pages: g.paths.map(page),
  }));
  const loose = loosePaths.map(page);
  return {
    path: `/root/${name}`,
    name,
    pages: [...loose, ...groupObjs.flatMap((g) => g.pages)],
    groups: groupObjs,
    loose,
  };
}

beforeEach(() => {
  setLanguagePref("zh");
});

describe("添加图片来源弹窗", () => {
  it("关闭时不渲染任何内容", () => {
    const html = renderToStaticMarkup(
      <AddSourceDialog
        open={false}
        onClose={noop}
        onPickImages={noop}
        onPickFolder={noop}
        onPickCbz={noop}
      />,
    );
    expect(html).toBe("");
  });

  it("提供「选择图片」「从文件夹添加」与「从 CBZ 添加」三项及说明", () => {
    const html = renderToStaticMarkup(
      <AddSourceDialog
        open
        onClose={noop}
        onPickImages={noop}
        onPickFolder={noop}
        onPickCbz={noop}
      />,
    );
    expect(html).toContain("添加图片");
    expect(html).toContain("选择要添加的图片来源：");
    expect(html).toContain("选择图片");
    expect(html).toContain("可多选图片文件，按文件名自然排序，追加到当前任务末尾");
    expect(html).toContain("从文件夹添加");
    expect(html).toContain(
      "递归读取文件夹内全部图片（按文件夹路径排序），批量追加到当前任务末尾",
    );
    expect(html).toContain("从 CBZ 添加");
    expect(html).toContain(
      "多选 .cbz 漫画包，解压后按包内路径排序追加到当前任务末尾",
    );
  });

  it("英文界面无中文残留", () => {
    setLanguagePref("en");
    const html = renderToStaticMarkup(
      <AddSourceDialog
        open
        onClose={noop}
        onPickImages={noop}
        onPickFolder={noop}
        onPickCbz={noop}
      />,
    );
    expect(html).toContain("Add from folder");
    expect(html).toContain("Add from CBZ");
    expect(html).toContain("Choose where to add images from:");
    expect(html).not.toMatch(/[\u4e00-\u9fff]/);
  });
});

describe("从文件夹添加预览弹窗", () => {
  it("有子文件夹时可勾选按子文件夹建话，并显示文件夹列表与页数", () => {
    const folders = [
      folder("vol1", ["/root/vol1/cover.jpg"], [{ name: "ch1", paths: ["/root/vol1/ch1/001.jpg"] }]),
      folder("vol2", ["/root/vol2/001.jpg", "/root/vol2/002.jpg"]),
    ];
    const html = renderToStaticMarkup(
      <FolderAddPreviewDialog
        folders={folders}
        busy={false}
        onCancel={noop}
        onConfirm={noop}
      />,
    );
    expect(html).toContain("已选 2 个文件夹");
    expect(html).toContain("共 4 页");
    expect(html).toContain("vol1");
    expect(html).toContain("1 个子文件夹");
    expect(html).toContain("每个子文件夹建一话");
    expect(html).toContain("识别到 1 个子文件夹，将各新建一话（默认话名）；根目录散图归入未分组。");
    // 默认不勾选：按钮显示只添加页数
    expect(html).toContain("添加 4 页");
    expect(html).not.toContain("添加 4 页并新建 1 话");
    // 复选框可用
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*>/);
    expect(html).not.toMatch(/<input[^>]*type="checkbox"[^>]*disabled=""/);
  });

  it("没有子文件夹时禁用勾选并提示全部归入未分组", () => {
    const folders = [folder("vol1", ["/root/vol1/001.jpg", "/root/vol1/002.jpg"])];
    const html = renderToStaticMarkup(
      <FolderAddPreviewDialog
        folders={folders}
        busy={false}
        onCancel={noop}
        onConfirm={noop}
      />,
    );
    expect(html).toContain("所选文件夹没有子文件夹，全部图片将归入未分组。");
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*disabled=""/);
    expect(html).toContain("添加 2 页");
  });

  it("英文界面与后端错误文案已本地化", () => {
    setLanguagePref("en");
    const folders = [
      folder("vol1", [], [{ name: "ch1", paths: ["/root/vol1/ch1/001.jpg", "/root/vol1/ch1/002.jpg"] }]),
    ];
    const html = renderToStaticMarkup(
      <FolderAddPreviewDialog
        folders={folders}
        busy={false}
        onCancel={noop}
        onConfirm={noop}
      />,
    );
    expect(html).toContain("Add from folder");
    expect(html).toContain("Create one chapter per subfolder");
    expect(html).toContain("Add 2 pages");
    expect(html).not.toMatch(/[\u4e00-\u9fff]/);
    expect(translate("所选文件夹里没有可打包的图片")).toBe(
      "No packable images found in the selected folders",
    );
  });
});
