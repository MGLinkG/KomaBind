import { useEffect, useState } from "react";

/** 状态 + localStorage 持久化（JSON 序列化，失败时静默降级为内存状态）。 */
export function usePersistentState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // 存储不可用（隐私模式 / 配额满）时忽略，不影响功能。
    }
  }, [key, value]);

  return [value, setValue] as const;
}
