import { beforeEach, describe, expect, it } from "vitest";
import { setLanguagePref } from "@/i18n";
import {
  basename,
  ensureCbzExtension,
  fileStem,
  naturalCompare,
  sanitizeFilename,
  splitFilename,
} from "./filename";

// 以下断言基于中文界面文案；英文行为在 src/i18n/i18n.test.ts 中覆盖。
beforeEach(() => {
  setLanguagePref("zh");
});

describe("sanitizeFilename", () => {
  it("替换非法字符并处理空名", () => {
    expect(sanitizeFilename("a/b:c")).toBe("a_b_c");
    expect(sanitizeFilename("   ")).toBe("未命名");
  });

  it("处理 Windows 保留设备名（含扩展名形式）", () => {
    expect(sanitizeFilename("CON")).toBe("_CON");
    expect(sanitizeFilename("nul.txt")).toBe("_nul.txt");
    expect(sanitizeFilename("COM1")).toBe("_COM1");
    expect(sanitizeFilename("LPT9.log")).toBe("_LPT9.log");
    expect(sanitizeFilename("COM10")).toBe("COM10");
  });

  it("清理控制字符与尾部点/空格", () => {
    expect(sanitizeFilename("a\u0001b")).toBe("a_b");
    expect(sanitizeFilename("  title. . ")).toBe("title");
    expect(sanitizeFilename("...")).toBe("未命名");
  });
});

describe("自然排序与路径拆分", () => {
  it("数字按自然顺序比较", () => {
    expect(naturalCompare("2.jpg", "10.jpg")).toBeLessThan(0);
    const sorted = ["10.jpg", "2.jpg", "1.jpg"].sort(naturalCompare);
    expect(sorted).toEqual(["1.jpg", "2.jpg", "10.jpg"]);
  });

  it("basename / fileStem / splitFilename 兼容两种分隔符", () => {
    expect(basename("/a/b/cover.PNG")).toBe("cover.PNG");
    expect(basename("C:\\comics\\book\\")).toBe("book");
    expect(fileStem("cover.PNG")).toBe("cover");
    expect(fileStem("noext")).toBe("noext");
    expect(splitFilename("cover.PNG")).toEqual({ stem: "cover", ext: ".PNG" });
    expect(splitFilename("noext")).toEqual({ stem: "noext", ext: "" });
  });

  it("ensureCbzExtension 仅在缺少 .cbz 时补全", () => {
    expect(ensureCbzExtension("/out/book.cbz")).toBe("/out/book.cbz");
    expect(ensureCbzExtension("C:\\out\\BOOK.CBZ")).toBe("C:\\out\\BOOK.CBZ");
    expect(ensureCbzExtension("/out/book")).toBe("/out/book.cbz");
    expect(ensureCbzExtension("/out/book.zip")).toBe("/out/book.zip.cbz");
  });
});
