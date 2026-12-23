/**
 * 关闭主窗口 / 退出应用时的行为决策（纯函数，便于单测）。
 * 偏好持久化于 localStorage（与界面偏好一致），默认「每次询问」。
 */
export type CloseAction = "ask" | "tray" | "quit";

export const CLOSE_ACTION_KEY = "komabind.closeAction";
export const DEFAULT_CLOSE_ACTION: CloseAction = "ask";

/** 退出确认弹窗里可直接执行的两个动作（「取消」不落盘）。 */
export type ExitChoice = "tray" | "quit";

/** 解析持久化值：非法或缺失时回退默认值，避免旧数据 / 手改 localStorage 导致异常行为。 */
export function parseCloseAction(raw: unknown): CloseAction {
  return raw === "ask" || raw === "tray" || raw === "quit" ? raw : DEFAULT_CLOSE_ACTION;
}

export interface CloseDecisionInput {
  /** 当前内存中的任务数（任务未持久化，真正退出即丢失）。 */
  taskCount: number;
  /** 是否正在打包 / 导出 / 清理等处理中：处理期间禁止退出或隐藏，避免中断写盘。 */
  busy: boolean;
  /** 用户记住的关闭行为。 */
  action: CloseAction;
}

export type CloseDecision =
  | { kind: "busy" }
  | { kind: "ask" }
  | { kind: "tray" }
  | { kind: "quit" };

/**
 * 决定一次关闭请求要做什么：
 * - 处理中（busy）→ 拦截并提示等待，避免打包写盘被中断；
 * - 已记住「最小化到托盘 / 直接退出」→ 直接执行；
 * - 「每次询问」：有任务才弹确认框，空状态直接退出不打扰。
 */
export function decideCloseAction({
  taskCount,
  busy,
  action,
}: CloseDecisionInput): CloseDecision {
  if (busy) return { kind: "busy" };
  if (action === "tray") return { kind: "tray" };
  if (action === "quit") return { kind: "quit" };
  return taskCount > 0 ? { kind: "ask" } : { kind: "quit" };
}

/** 弹窗中选择动作后决定新的持久化偏好：只有勾选「记住我的选择」才覆盖。 */
export function nextCloseAction(
  current: CloseAction,
  choice: ExitChoice,
  remember: boolean,
): CloseAction {
  return remember ? choice : current;
}
