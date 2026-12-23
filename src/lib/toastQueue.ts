/**
 * 提示条队列的确定性规则：
 * - 最多同时保留 `max` 条（默认 3），超出时挤掉最旧的；
 * - 相同类型 + 相同文案视为重复提示：合并为最新一条（保留最新的操作回调与撤销目标）；
 * - 返回被移除的条目，便于调用方清理对应定时器。
 */

export const MAX_TOASTS = 3;

export interface ToastLike {
  id: string;
  kind: "ok" | "err";
  text: string;
}

/** 合并键：类型 + 文案；与 id、操作回调无关。 */
export function toastMergeKey(toast: Pick<ToastLike, "kind" | "text">): string {
  return `${toast.kind}\u0000${toast.text}`;
}

export function enqueueToast<T extends ToastLike>(
  list: readonly T[],
  toast: T,
  max: number = MAX_TOASTS,
): { list: T[]; removed: T[] } {
  const limit = Math.max(1, Math.floor(max));
  const key = toastMergeKey(toast);
  const removed: T[] = [];
  const kept: T[] = [];
  for (const item of list) {
    if (toastMergeKey(item) === key) removed.push(item);
    else kept.push(item);
  }
  const next = [...kept, toast];
  while (next.length > limit) {
    const evicted = next.shift();
    if (evicted) removed.push(evicted);
  }
  return { list: next, removed };
}

/** 到点自动移除指定 id；若已被合并/挤掉则原样返回同一引用。 */
export function dismissToast<T extends ToastLike>(list: readonly T[], id: string): T[] {
  const next = list.filter((item) => item.id !== id);
  return next.length === list.length ? (list as T[]) : next;
}
