import { useCallback, useEffect, useState } from "react";

// ===== 外观偏好：主题模式 / 纯黑深色 / 强调色 / 界面密度 / 动态效果 =====

export type ThemeMode = "light" | "dark" | "system";
export type AccentId = "violet" | "ocean" | "teal" | "amber" | "rose" | "red" | "slate";
export type Density = "standard" | "compact";
export type MotionPref = "standard" | "reduced";

export interface AccentDef {
  id: AccentId;
  label: string;
  /** 浅色主题主色 */
  color: string;
  /** 深色主题主色（未填则自动提亮） */
  darkColor?: string;
  /** 渐变辅助色（FAB / Logo） */
  secondary: string;
}

export const ACCENTS: AccentDef[] = [
  { id: "violet", label: "蓝紫", color: "#6C63FF", darkColor: "#7B75FF", secondary: "#3ECFCF" },
  { id: "ocean", label: "海蓝", color: "#3B82F6", darkColor: "#60A5FA", secondary: "#38BDF8" },
  { id: "teal", label: "青绿", color: "#10B981", darkColor: "#34D399", secondary: "#2DD4BF" },
  { id: "amber", label: "琥珀", color: "#F59E0B", darkColor: "#FBBF24", secondary: "#FB923C" },
  { id: "rose", label: "玫红", color: "#EC4899", darkColor: "#F472B6", secondary: "#FB7185" },
  { id: "red", label: "朱红", color: "#EF4444", darkColor: "#F87171", secondary: "#FB923C" },
  { id: "slate", label: "石墨", color: "#64748B", darkColor: "#94A3B8", secondary: "#94A3B8" },
];

export const DEFAULT_ACCENT: AccentId = "violet";

const KEY_THEME = "komabind-theme";
const KEY_ACCENT = "komabind-accent";
const KEY_DENSITY = "komabind-density";
const KEY_MOTION = "komabind-motion";
const KEY_PURE_BLACK = "komabind-pure-black";
const MEDIA = "(prefers-color-scheme: dark)";

export interface AppearanceState {
  mode: ThemeMode;
  /** 纯黑深色（OLED）开关：仅在实际为深色主题时生效，状态始终保留 */
  pureBlack: boolean;
  accent: AccentId;
  density: Density;
  motion: MotionPref;
  /** 解析后的实际明暗主题 */
  resolved: "light" | "dark";
  setMode: (m: ThemeMode) => void;
  setPureBlack: (v: boolean) => void;
  setAccent: (a: AccentId) => void;
  setDensity: (d: Density) => void;
  setMotion: (m: MotionPref) => void;
  reset: () => void;
}

// ---------- 颜色工具 ----------

function parseHex(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

function toHex([r, g, b]: [number, number, number]): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** amount > 0 向白色提亮，< 0 向黑色压暗 */
function shade(hex: string, amount: number): string {
  const [r, g, b] = parseHex(hex);
  const target = amount > 0 ? 255 : 0;
  const t = Math.min(1, Math.abs(amount));
  return toHex([r + (target - r) * t, g + (target - g) * t, b + (target - b) * t]);
}

// ---------- 应用到 DOM ----------

function applyTheme(resolved: "light" | "dark") {
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
}

function applyAccent(accent: AccentId, resolved: "light" | "dark") {
  const def = ACCENTS.find((a) => a.id === accent) ?? ACCENTS[0];
  const primary =
    resolved === "dark" ? def.darkColor ?? shade(def.color, 0.14) : def.color;
  const [r, g, b] = parseHex(primary);
  const rgb = `${r}, ${g}, ${b}`;
  const root = document.documentElement;
  root.dataset.accent = def.id;
  // 覆盖 tokens.css 中的品牌色衍生变量（内联样式优先级最高）
  root.style.setProperty("--primary", primary);
  root.style.setProperty("--primary-strong", shade(primary, resolved === "dark" ? -0.1 : -0.14));
  root.style.setProperty("--secondary", def.secondary);
  root.style.setProperty("--primary-soft", `rgba(${rgb}, ${resolved === "dark" ? 0.18 : 0.12})`);
  root.style.setProperty(
    "--shadow-primary",
    `0 6px 20px rgba(${rgb}, ${resolved === "dark" ? 0.4 : 0.35})`,
  );
}

// ---------- 读取持久化值 ----------

function read<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}

const THEME_MODES = ["light", "dark", "system"] as const;
const ACCENT_IDS = ACCENTS.map((a) => a.id) as AccentId[];
const DENSITIES = ["standard", "compact"] as const;
const MOTIONS = ["standard", "reduced"] as const;
const PURE_BLACK_VALUES = ["on", "off"] as const;

/** 全局外观偏好：主题模式、纯黑深色、强调色、界面密度、动态效果，全部持久化到 localStorage。 */
export function useAppearance(): AppearanceState {
  const [mode, setMode] = useState<ThemeMode>(() =>
    read<ThemeMode>(KEY_THEME, THEME_MODES, "system"),
  );
  const [pureBlack, setPureBlack] = useState<boolean>(
    () => read(KEY_PURE_BLACK, PURE_BLACK_VALUES, "off") === "on",
  );
  const [accent, setAccent] = useState<AccentId>(() =>
    read<AccentId>(KEY_ACCENT, ACCENT_IDS, DEFAULT_ACCENT),
  );
  const [density, setDensity] = useState<Density>(() =>
    read<Density>(KEY_DENSITY, DENSITIES, "standard"),
  );
  const [motion, setMotion] = useState<MotionPref>(() =>
    read<MotionPref>(KEY_MOTION, MOTIONS, "standard"),
  );
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.matchMedia(MEDIA).matches : false,
  );

  // 监听系统主题变化（跟随系统模式需要实时重解析）
  useEffect(() => {
    const mq = window.matchMedia(MEDIA);
    const handler = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  const resolved: "light" | "dark" =
    mode === "system" ? (systemDark ? "dark" : "light") : mode;

  useEffect(() => {
    applyTheme(resolved);
    try {
      localStorage.setItem(KEY_THEME, mode);
    } catch {
      /* 存储不可用时忽略 */
    }
  }, [mode, resolved]);

  // 纯黑标记始终写入 DOM，是否生效交给 tokens.css 的
  // :root[data-theme="dark"][data-pure-black="true"] 选择器判断，
  // 这样「跟随系统」在明暗之间切换时无需额外同步逻辑。
  useEffect(() => {
    document.documentElement.dataset.pureBlack = pureBlack ? "true" : "false";
    try {
      localStorage.setItem(KEY_PURE_BLACK, pureBlack ? "on" : "off");
    } catch {
      /* 存储不可用时忽略 */
    }
  }, [pureBlack]);

  useEffect(() => {
    applyAccent(accent, resolved);
    try {
      localStorage.setItem(KEY_ACCENT, accent);
    } catch {
      /* 存储不可用时忽略 */
    }
  }, [accent, resolved]);

  useEffect(() => {
    document.documentElement.dataset.density = density;
    try {
      localStorage.setItem(KEY_DENSITY, density);
    } catch {
      /* 存储不可用时忽略 */
    }
  }, [density]);

  useEffect(() => {
    document.documentElement.dataset.motion = motion;
    try {
      localStorage.setItem(KEY_MOTION, motion);
    } catch {
      /* 存储不可用时忽略 */
    }
  }, [motion]);

  const reset = useCallback(() => {
    setMode("system");
    setPureBlack(false);
    setAccent(DEFAULT_ACCENT);
    setDensity("standard");
    setMotion("standard");
  }, []);

  return {
    mode,
    pureBlack,
    accent,
    density,
    motion,
    resolved,
    setMode,
    setPureBlack,
    setAccent,
    setDensity,
    setMotion,
    reset,
  };
}
