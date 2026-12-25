import { describe, expect, it } from "vitest";
import {
  findNameConflict,
  hasNameConflict,
  normalizeNameKey,
  uniqueNameWithSuffix,
} from "./nameConflicts";

describe("名称重名判定", () => {
  it("去除首尾空白并忽略大小写比较", () => {
    expect(normalizeNameKey("  Book One  ")).toBe("book one");
    expect(hasNameConflict(["Book One"], "  book one ")).toBe(true);
    expect(hasNameConflict(["第一话"], " 第一话 ")).toBe(true);
    expect(findNameConflict(["Book One"], "book two")).toBeNull();
  });

  it("空名称不构成重名", () => {
    expect(hasNameConflict(["", "第一话"], "   ")).toBe(false);
  });

  it("返回已存在的原始名称", () => {
    expect(findNameConflict(["第一话", "Chapter 1"], "chapter 1")).toBe("Chapter 1");
  });
});

describe("重名自动后缀", () => {
  it("未重名时返回去空白后的原名", () => {
    expect(uniqueNameWithSuffix("  第一话  ", ["第二话"])).toBe("第一话");
  });

  it("重名时追加「 (2)」并跳过已占用的递增后缀", () => {
    expect(uniqueNameWithSuffix("第一话", ["第一话"])).toBe("第一话 (2)");
    expect(uniqueNameWithSuffix("Book", ["Book", "book (2)"])).toBe("Book (3)");
    expect(
      uniqueNameWithSuffix("Book", ["Book", "Book (2)", "Book (3)"]),
    ).toBe("Book (4)");
  });

  it("输入本身已带序号后缀时继续递增", () => {
    expect(uniqueNameWithSuffix("Book (2)", ["Book (2)"])).toBe("Book (3)");
    expect(uniqueNameWithSuffix("Book (5)", ["Book (5)", "Book (6)"])).toBe(
      "Book (7)",
    );
  });

  it("看起来像年份的括号后缀不当作递增序号，按原名追加", () => {
    expect(uniqueNameWithSuffix("年鉴 (2024)", ["年鉴 (2024)"])).toBe(
      "年鉴 (2024) (2)",
    );
  });

  it("空名称返回空串", () => {
    expect(uniqueNameWithSuffix("   ", ["第一话"])).toBe("");
  });
});
