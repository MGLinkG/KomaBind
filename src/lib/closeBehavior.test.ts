import { describe, expect, it } from "vitest";
import {
  CLOSE_ACTION_KEY,
  DEFAULT_CLOSE_ACTION,
  decideCloseAction,
  nextCloseAction,
  parseCloseAction,
} from "./closeBehavior";

describe("关闭行为决策", () => {
  it("默认偏好为「每次询问」", () => {
    expect(DEFAULT_CLOSE_ACTION).toBe("ask");
    expect(CLOSE_ACTION_KEY).toBe("komabind.closeAction");
  });

  it("解析持久化值：仅接受三个合法值，其余回退默认", () => {
    expect(parseCloseAction("ask")).toBe("ask");
    expect(parseCloseAction("tray")).toBe("tray");
    expect(parseCloseAction("quit")).toBe("quit");
    expect(parseCloseAction(null)).toBe("ask");
    expect(parseCloseAction(undefined)).toBe("ask");
    expect(parseCloseAction("minimize")).toBe("ask");
    expect(parseCloseAction(1)).toBe("ask");
  });

  it("处理中一律拦截，不弹窗也不退出", () => {
    for (const action of ["ask", "tray", "quit"] as const) {
      for (const taskCount of [0, 3]) {
        expect(decideCloseAction({ taskCount, busy: true, action })).toEqual({
          kind: "busy",
        });
      }
    }
  });

  it("「每次询问」：有任务才弹确认，空状态直接退出", () => {
    expect(decideCloseAction({ taskCount: 0, busy: false, action: "ask" })).toEqual({
      kind: "quit",
    });
    expect(decideCloseAction({ taskCount: 1, busy: false, action: "ask" })).toEqual({
      kind: "ask",
    });
    expect(decideCloseAction({ taskCount: 5, busy: false, action: "ask" })).toEqual({
      kind: "ask",
    });
  });

  it("已记住偏好：无论是否有任务都直接执行，不再打扰", () => {
    for (const taskCount of [0, 2]) {
      expect(decideCloseAction({ taskCount, busy: false, action: "tray" })).toEqual({
        kind: "tray",
      });
      expect(decideCloseAction({ taskCount, busy: false, action: "quit" })).toEqual({
        kind: "quit",
      });
    }
  });

  it("勾选「记住我的选择」才覆盖偏好，取消不落盘", () => {
    expect(nextCloseAction("ask", "tray", true)).toBe("tray");
    expect(nextCloseAction("ask", "quit", true)).toBe("quit");
    expect(nextCloseAction("ask", "tray", false)).toBe("ask");
    expect(nextCloseAction("tray", "quit", false)).toBe("tray");
    expect(nextCloseAction("tray", "quit", true)).toBe("quit");
  });
});
