import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildLatestJson, readReleaseNotes } from "./generate-latest-json.mjs";

const tempDirs = [];
function makeTempRepo() {
  const root = mkdtempSync(join(tmpdir(), "koma-latest-"));
  tempDirs.push(root);
  mkdirSync(join(root, ".github", "release-notes"), { recursive: true });
  return root;
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const FILES = [
  "KomaBind.app.tar.gz",
  "KomaBind.app.tar.gz.sig",
  "KomaBind_0.1.2_x64-setup.exe",
  "KomaBind_0.1.2_x64-setup.exe.sig",
  "KomaBind_0.1.2_aarch64.dmg",
];

const readSignature = (name) =>
  ({
    "KomaBind.app.tar.gz.sig": "  mac-sig  \n",
    "KomaBind_0.1.2_x64-setup.exe.sig": "win-sig\n",
  })[name] ?? "";

describe("生成 latest.json", () => {
  it("同时登记 macOS 双架构与 Windows 平台", () => {
    const latest = buildLatestJson({
      files: FILES,
      tag: "v0.1.2",
      readSignature,
      notes: "修复问题并新增应用内更新",
      pubDate: "2026-12-23T08:00:00.000Z",
    });

    expect(latest.version).toBe("0.1.2");
    expect(latest.notes).toBe("修复问题并新增应用内更新");
    expect(latest.pub_date).toBe("2026-12-23T08:00:00.000Z");
    expect(Object.keys(latest.platforms).sort()).toEqual([
      "darwin-aarch64",
      "darwin-x86_64",
      "windows-x86_64",
    ]);
    expect(latest.platforms["darwin-aarch64"]).toEqual({
      signature: "mac-sig",
      url: "https://github.com/MGLinkG/KomaBind/releases/download/v0.1.2/KomaBind.app.tar.gz",
    });
    expect(latest.platforms["darwin-x86_64"]).toEqual(latest.platforms["darwin-aarch64"]);
    expect(latest.platforms["windows-x86_64"]).toEqual({
      signature: "win-sig",
      url: "https://github.com/MGLinkG/KomaBind/releases/download/v0.1.2/KomaBind_0.1.2_x64-setup.exe",
    });
  });

  it("未提供更新说明时生成默认中文文案", () => {
    const latest = buildLatestJson({ files: FILES, tag: "0.2.0", readSignature });
    expect(latest.version).toBe("0.2.0");
    expect(latest.notes).toContain("KomaBind 0.2.0");
  });

  it("缺少 macOS 签名时报错", () => {
    expect(() =>
      buildLatestJson({
        files: FILES.filter((f) => f !== "KomaBind.app.tar.gz.sig"),
        tag: "v0.1.2",
        readSignature,
      }),
    ).toThrow(/缺少 macOS 更新包签名/);
  });

  it("缺少 Windows 安装包或签名时报错", () => {
    expect(() =>
      buildLatestJson({
        files: FILES.filter((f) => !f.endsWith("-setup.exe")),
        tag: "v0.1.2",
        readSignature,
      }),
    ).toThrow(/缺少 Windows 安装包/);
    expect(() =>
      buildLatestJson({
        files: FILES.filter((f) => f !== "KomaBind_0.1.2_x64-setup.exe.sig"),
        tag: "v0.1.2",
        readSignature,
      }),
    ).toThrow(/缺少 Windows 安装包签名/);
  });

  it("版本标签为空时报错", () => {
    expect(() => buildLatestJson({ files: FILES, tag: "v", readSignature })).toThrow(
      /版本标签不能为空/,
    );
  });
});

describe("读取发布说明文件", () => {
  it("读取仓库内对应标签的发布说明并去除首尾空白", () => {
    const root = makeTempRepo();
    writeFileSync(
      join(root, ".github", "release-notes", "v0.2.0.md"),
      "\n## 新增\n- 启动更新提示弹窗\n",
    );
    expect(readReleaseNotes("v0.2.0", root)).toBe("## 新增\n- 启动更新提示弹窗");
  });

  it("文件缺失或为空时返回 undefined，由 latest.json 使用默认文案", () => {
    const root = makeTempRepo();
    expect(readReleaseNotes("v0.2.1", root)).toBeUndefined();
    writeFileSync(join(root, ".github", "release-notes", "v0.2.2.md"), "  \n");
    expect(readReleaseNotes("v0.2.2", root)).toBeUndefined();
    expect(readReleaseNotes("", root)).toBeUndefined();
  });
});
