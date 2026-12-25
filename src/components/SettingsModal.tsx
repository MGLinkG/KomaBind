import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { Trans } from "react-i18next";
import { getVersion } from "@tauri-apps/api/app";
import { clearThumbCache, thumbCacheStats, type ThumbCacheStats } from "@/lib/api";
import { ACCENTS, type AppearanceState, type ThemeMode } from "@/lib/appearance";
import { invalidateThumbnails } from "@/lib/thumbnails";
import { RENDER_LIMIT_OPTIONS } from "@/lib/renderLimit";
import {
  downloadPercent,
  formatDownloadProgress,
  isUpdateInProgressStatus,
  type UpdateState,
} from "@/lib/updater";
import {
  dateLocale,
  OTHER_LANGUAGES,
  useLanguage,
  useT,
  type LanguagePref,
  type TKey,
} from "@/i18n";
import {
  CacheIcon,
  CheckIcon,
  ChevronDownIcon,
  GearIcon,
  InfoIcon,
  LayersIcon,
  PaletteIcon,
  RefreshIcon,
  SlidersIcon,
  WindowIcon,
} from "./Icons";
import Switch from "./Switch";
import appLogo from "@/assets/KomaBind-icon.png";
import type { CloseAction } from "@/lib/closeBehavior";
import type { ChapterViewerScope } from "@/lib/chapterViewerScope";

export type SettingsPage =
  | "general"
  | "appearance"
  | "performance"
  | "cache"
  | "more"
  | "about"
  | "update";

interface SettingsModalProps {
  open: boolean;
  /** 打开时定位到的分类页（默认「外观」）。 */
  initialPage?: SettingsPage;
  onClose: () => void;
  appearance: AppearanceState;
  /** 全量渲染上限（页，0 = 不限） */
  renderLimit: number;
  onRenderLimitChange: (limit: number) => void;
  /** 关闭主窗口时的默认行为（每次询问 / 最小化到托盘 / 直接退出）。 */
  closeAction: CloseAction;
  onCloseActionChange: (action: CloseAction) => void;
  /** 应用内更新状态与操作（由 App 层的 useAppUpdater 提供）。 */
  updateState: UpdateState;
  onCheckUpdate: () => void;
  /** 下载并校验更新包（不退出，完成后可继续处理任务）。 */
  onDownloadUpdate: () => void;
  /** 安装已下载的更新并重启。 */
  onInstallUpdate: () => void;
  onRelaunch: () => void;
  /** 当前任务数：更新重启前提示会自动保存并恢复。 */
  taskCount: number;
  /** 任务工作区自动保存（整份工作区快照存到本机应用数据目录）。 */
  workspaceAutoSave: boolean;
  onWorkspaceAutoSaveChange: (enabled: boolean) => void;
  /** 最近一次保存时间（ms）；null 表示当前没有已保存快照。 */
  workspaceSavedAt: number | null;
  onClearSavedWorkspace: () => void;
  /** 打开 GitHub Releases 网页（手动下载备用入口）。 */
  onOpenReleases: () => void;
  onOpenRepo: () => void;
  /** 打开完整免责声明文档。 */
  onOpenDisclaimer: () => void;
  /** 分话视图双击打开大图后的翻页范围（更多选项页）。 */
  chapterViewerScope: ChapterViewerScope;
  onChapterViewerScopeChange: (scope: ChapterViewerScope) => void;
}

const NAV_ITEMS: { id: SettingsPage; label: TKey; Icon: typeof PaletteIcon }[] = [
  { id: "general", label: "常规", Icon: WindowIcon },
  { id: "appearance", label: "外观", Icon: PaletteIcon },
  { id: "performance", label: "性能", Icon: LayersIcon },
  { id: "cache", label: "缓存", Icon: CacheIcon },
  { id: "more", label: "更多选项", Icon: SlidersIcon },
  { id: "about", label: "关于", Icon: InfoIcon },
  { id: "update", label: "更新", Icon: RefreshIcon },
];

const PAGE_TITLE: Record<SettingsPage, TKey> = {
  general: "常规",
  appearance: "外观",
  performance: "性能",
  cache: "缓存",
  more: "更多选项",
  about: "关于 KomaBind",
  update: "更新",
};

/** 关闭主窗口时的行为选项（与退出确认弹窗的「记住我的选择」共用同一偏好）。 */
const CLOSE_ACTION_OPTIONS: { value: CloseAction; label: TKey }[] = [
  { value: "ask", label: "每次询问" },
  { value: "tray", label: "最小化到托盘" },
  { value: "quit", label: "直接退出" },
];

const LANGUAGE_OPTIONS: { value: LanguagePref; label: TKey }[] = [
  { value: "system", label: "跟随系统" },
  { value: "zh", label: "简体中文" },
  { value: "en", label: "English" },
];

/** 字节数 → 人类可读文案（1.2 MB / 356 KB）。 */
function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 || value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

type CacheState =
  | { status: "loading" }
  | { status: "ready"; stats: ThumbCacheStats }
  | { status: "error"; message: string };

const THEME_OPTIONS: { value: ThemeMode; label: TKey }[] = [
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
  { value: "system", label: "跟随系统" },
];

/** 关于页第三方软件声明的可展开分类（组件名与许可证不随界面语言变化）。 */
const THIRD_PARTY_GROUPS: { label: TKey; detail: string }[] = [
  {
    label: "界面与交互",
    detail:
      "React · react-dom · i18next · react-i18next · @dnd-kit · @tanstack/react-virtual (MIT)",
  },
  {
    label: "图片解码与 CBZ 打包",
    detail: "image · zip · natord · walkdir (MIT / Apache-2.0)",
  },
  {
    label: "桌面框架与插件",
    detail: "Tauri 2 · tauri-plugin-* · serde (Apache-2.0 OR MIT)",
  },
];

/** 主题预览卡片里的迷你界面示意图（用固定颜色绘制，反映所选主题）。 */
function ThemeMock({ mode }: { mode: ThemeMode }) {
  return (
    <span className={`theme-mock ${mode}`} aria-hidden="true">
      <span className="tm-side">
        <span className="tm-dot" />
        <span className="tm-line" />
        <span className="tm-line short" />
        <span className="tm-line" />
        <span className="tm-line short" />
      </span>
      <span className="tm-main">
        <span className="tm-head">
          <span className="tm-top" />
          <span className="tm-pill" />
        </span>
        <span className="tm-cards">
          <span className="tm-card" />
          <span className="tm-card" />
          <span className="tm-card" />
        </span>
        <span className="tm-bar w70" />
        <span className="tm-bar w50" />
        <span className="tm-ring" />
      </span>
    </span>
  );
}

/** 设置弹窗：常见桌面软件「左侧分类导航 + 右侧选项内容」布局。 */
export default function SettingsModal({
  open,
  initialPage = "appearance",
  onClose,
  appearance,
  renderLimit,
  onRenderLimitChange,
  closeAction,
  onCloseActionChange,
  updateState,
  onCheckUpdate,
  onDownloadUpdate,
  onInstallUpdate,
  onRelaunch,
  taskCount,
  workspaceAutoSave,
  onWorkspaceAutoSaveChange,
  workspaceSavedAt,
  onClearSavedWorkspace,
  onOpenReleases,
  onOpenRepo,
  onOpenDisclaimer,
  chapterViewerScope,
  onChapterViewerScopeChange,
}: SettingsModalProps) {
  const t = useT();
  const {
    pref: langPref,
    language,
    setPref: setLangPref,
  } = useLanguage();
  const [page, setPage] = useState<SettingsPage>(initialPage);
  const [langOpen, setLangOpen] = useState(false);
  const [version, setVersion] = useState("0.1.11");
  const [cacheState, setCacheState] = useState<CacheState>({ status: "loading" });
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheNote, setCacheNote] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null,
  );
  const closeRef = useRef<HTMLButtonElement>(null);
  const langBoxRef = useRef<HTMLDivElement>(null);
  // 用 ref 持有 onClose / 下拉开关状态，避免 effect 因回调或状态变化重跑把页面重置回「外观」
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const langOpenRef = useRef(langOpen);
  langOpenRef.current = langOpen;

  // 每次打开定位到指定分类页；Esc 先收起语言下拉再关闭弹窗；聚焦关闭按钮
  useEffect(() => {
    if (!open) return;
    setPage(initialPage);
    setLangOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (langOpenRef.current) {
        setLangOpen(false);
        return;
      }
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open, initialPage]);

  // 点击语言下拉外部时收起
  useEffect(() => {
    if (!langOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (langBoxRef.current && !langBoxRef.current.contains(e.target as Node)) {
        setLangOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [langOpen]);

  // 从 Tauri 读取应用版本，非 Tauri 环境回退默认值
  useEffect(() => {
    if (!open) return;
    getVersion()
      .then((v) => {
        if (v) setVersion(v);
      })
      .catch(() => {});
  }, [open]);

  const loadCacheStats = useCallback(async () => {
    setCacheState({ status: "loading" });
    try {
      const stats = await thumbCacheStats();
      setCacheState({ status: "ready", stats });
    } catch (e) {
      setCacheState({ status: "error", message: String(e) });
    }
  }, []);

  // 进入「缓存」页时读取占用与文件数；离开或重新打开时清空上次提示
  useEffect(() => {
    if (!open || page !== "cache") return;
    setCacheNote(null);
    void loadCacheStats();
  }, [open, page, loadCacheStats]);

  const handleClearCache = useCallback(async () => {
    if (clearingCache) return;
    setClearingCache(true);
    setCacheNote(null);
    try {
      const freed = await clearThumbCache();
      // 通知仍挂载的缩略图重新请求，避免继续指向已删除的缓存文件
      invalidateThumbnails();
      setCacheNote({
        kind: "ok",
        text: t("已清理 {{size}}", { size: formatBytes(freed) }),
      });
      await loadCacheStats();
    } catch (e) {
      setCacheNote({
        kind: "err",
        text: t("清理失败：{{err}}", { err: String(e) }),
      });
    } finally {
      setClearingCache(false);
    }
  }, [clearingCache, loadCacheStats, t]);

  if (!open) return null;

  const accentLabel = t(
    (ACCENTS.find((a) => a.id === appearance.accent) ?? ACCENTS[0]).label as TKey,
  );
  const isDark = appearance.resolved === "dark";
  const locale = dateLocale(language);
  const currentOther = OTHER_LANGUAGES.find((o) => o.value === langPref);

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        {/* 左侧分类导航 */}
        <aside className="settings-nav">
          <div className="settings-nav-title" id="settings-title">
            <GearIcon size={13} />
            {t("设置")}
          </div>
          <nav className="settings-nav-list" aria-label={t("设置分类")}>
            {NAV_ITEMS.map(({ id, label, Icon }) => (
              <button
                key={id}
                className={`settings-nav-item ${page === id ? "active" : ""}`}
                onClick={() => {
                  setPage(id);
                  setLangOpen(false);
                }}
                aria-current={page === id ? "page" : undefined}
              >
                <Icon size={15} />
                {t(label)}
              </button>
            ))}
          </nav>
          <div className="settings-nav-foot">KomaBind v{version}</div>
        </aside>

        {/* 右侧内容区 */}
        <section className="settings-pane">
          <header className="settings-pane-head">
            <div className="settings-pane-title">{t(PAGE_TITLE[page])}</div>
            <button
              ref={closeRef}
              className="btn btn-icon btn-ghost"
              onClick={onClose}
              title={t("关闭（Esc）")}
              aria-label={t("关闭")}
            >
              ✕
            </button>
          </header>

          <div className="settings-pane-body">
            {page === "general" && (
              <>
                <section className="pref-section">
                  <div className="pref-section-title">{t("关闭主窗口时")}</div>
                  <div className="pref-section-desc">
                    {t(
                      "选择点击关闭、按 Esc 或退出应用时的默认行为；在退出确认弹窗中勾选「记住我的选择」也会同步更新此项。",
                    )}
                  </div>
                  <div className="pref-card">
                    <div className="pref-row">
                      <div className="pref-text">
                        <div className="pref-title">{t("默认关闭行为")}</div>
                        <div className="pref-desc">
                          {t("有未打包任务时按此设置执行；「每次询问」会在退出前弹出确认。")}
                        </div>
                      </div>
                      <div
                        className="seg pref-seg"
                        role="group"
                        aria-label={t("关闭主窗口时")}
                      >
                        {CLOSE_ACTION_OPTIONS.map((o) => (
                          <button
                            key={o.value}
                            className={closeAction === o.value ? "active" : ""}
                            aria-pressed={closeAction === o.value}
                            onClick={() => onCloseActionChange(o.value)}
                          >
                            {t(o.label)}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </section>

                <section className="pref-section">
                  <div className="pref-section-title">{t("系统托盘")}</div>
                  <div className="pref-section-desc">
                    {t(
                      "选择「最小化到托盘」后，应用会隐藏到系统托盘（Windows 通知区域 / macOS 菜单栏）并保留当前任务；点击托盘图标恢复窗口，右键菜单可退出。",
                    )}
                  </div>
                </section>

                <section className="pref-section">
                  <div className="pref-section-title">{t("任务自动保存")}</div>
                  <div className="pref-section-desc">
                    {t(
                      "任务列表、页序、裁剪、分话、可选的原 CBZ 与打包选项会自动保存到本机应用数据目录。安装更新、重启或意外退出后，下次启动时自动恢复；关闭开关会停止自动保存并清除已保存的任务快照。",
                    )}
                  </div>
                  <div className="pref-card">
                    <Switch
                      checked={workspaceAutoSave}
                      onChange={onWorkspaceAutoSaveChange}
                      title={t("自动保存当前任务")}
                      desc={t(
                        "任务改动后短暂延迟即保存到本机（不会上传）；更新重启前会再次保存，重启后自动恢复。",
                      )}
                    />
                    <div className="pref-row">
                      <div className="pref-text">
                        <div className="pref-title">{t("已保存的任务快照")}</div>
                        <div className="pref-desc">
                          {workspaceSavedAt
                            ? t("最近保存于 {{time}}", {
                                time: new Date(workspaceSavedAt).toLocaleString(locale),
                              })
                            : t("当前没有已保存的任务快照。")}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={onClearSavedWorkspace}
                        disabled={!workspaceSavedAt}
                      >
                        {t("清空已保存任务")}
                      </button>
                    </div>
                  </div>
                </section>
              </>
            )}

            {page === "appearance" && (
              <>
                {/* 语言 */}
                <section className="pref-section">
                  <div className="pref-section-title">{t("语言")}</div>
                  <div className="pref-section-desc">
                    {t(
                      "界面显示语言；「跟随系统」按操作系统语言自动选择，支持简体中文、繁體中文、English、日本語、한국어、Français、Deutsch、Español，切换立即生效。",
                    )}
                  </div>
                  <div className="seg pref-seg" role="group" aria-label={t("语言")}>
                    {LANGUAGE_OPTIONS.map((o) => (
                      <button
                        key={o.value}
                        className={langPref === o.value ? "active" : ""}
                        onClick={() => setLangPref(o.value)}
                        aria-pressed={langPref === o.value}
                      >
                        {t(o.label)}
                      </button>
                    ))}
                    {/* 第四个选项：下拉选择其他语言 */}
                    <div className="lang-more" ref={langBoxRef}>
                      <button
                        type="button"
                        className={`lang-more-btn ${currentOther ? "active" : ""}`}
                        onClick={() => setLangOpen((v) => !v)}
                        aria-haspopup="listbox"
                        aria-expanded={langOpen}
                        aria-label={t("选择其他语言")}
                        title={t("选择其他语言")}
                      >
                        <span>{currentOther ? currentOther.label : t("其他语言")}</span>
                        <ChevronDownIcon size={12} />
                      </button>
                      {langOpen && (
                        <div
                          className="sort-pop lang-pop"
                          role="listbox"
                          aria-label={t("其他语言")}
                        >
                          {OTHER_LANGUAGES.map((o) => {
                            const active = langPref === o.value;
                            return (
                              <button
                                key={o.value}
                                type="button"
                                role="option"
                                aria-selected={active}
                                className={`sort-item ${active ? "active" : ""}`}
                                onClick={() => {
                                  setLangOpen(false);
                                  setLangPref(o.value);
                                }}
                              >
                                <span className="sort-item-main">
                                  <span className="sort-item-label">{o.label}</span>
                                </span>
                                {active && <CheckIcon size={13} />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </section>

                {/* 颜色主题 */}
                <section className="pref-section">
                  <div className="pref-section-title">{t("颜色主题")}</div>
                  <div className="pref-section-desc">
                    {t("选择界面明暗风格；「跟随系统」会随操作系统外观自动切换。")}
                  </div>
                  <div
                    className="theme-previews"
                    role="radiogroup"
                    aria-label={t("颜色主题")}
                  >
                    {THEME_OPTIONS.map((o) => {
                      const active = appearance.mode === o.value;
                      return (
                        <button
                          key={o.value}
                          role="radio"
                          aria-checked={active}
                          className={`theme-preview ${active ? "active" : ""}`}
                          onClick={() => appearance.setMode(o.value)}
                        >
                          <ThemeMock mode={o.value} />
                          <span className="theme-preview-label">
                            <span className={`theme-radio ${active ? "on" : ""}`} aria-hidden="true" />
                            {t(o.label)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="pref-card pure-black-card">
                    <Switch
                      checked={appearance.pureBlack}
                      onChange={appearance.setPureBlack}
                      disabled={!isDark}
                      title={t("纯黑深色")}
                      desc={
                        isDark
                          ? t(
                              "背景纯黑、去掉蓝紫光晕，适合 OLED 屏幕；强调色保持不变。",
                            )
                          : t(
                              "仅在实际为深色主题时生效；当前为浅色，切换到深色或系统深色后自动启用。",
                            )
                      }
                    />
                  </div>
                </section>

                {/* 强调色 */}
                <section className="pref-section">
                  <div className="pref-section-title">{t("强调色")}</div>
                  <div className="pref-section-desc">
                    {t("用于按钮、选中态与悬浮入口的主色调。")}
                  </div>
                  <div className="accent-row" role="radiogroup" aria-label={t("强调色")}>
                    {ACCENTS.map((a) => {
                      const active = appearance.accent === a.id;
                      const label = t(a.label as TKey);
                      return (
                        <button
                          key={a.id}
                          role="radio"
                          aria-checked={active}
                          aria-label={label}
                          title={label}
                          className={`accent-swatch ${active ? "active" : ""}`}
                          style={{ "--sw-color": a.color } as CSSProperties}
                          onClick={() => appearance.setAccent(a.id)}
                        >
                          {active && (
                            <span className="accent-check" aria-hidden="true">
                              ✓
                            </span>
                          )}
                        </button>
                      );
                    })}
                    <span className="accent-current">
                      {t("当前：{{label}}", { label: accentLabel })}
                    </span>
                  </div>
                </section>

                {/* 界面与动效 */}
                <section className="pref-section">
                  <div className="pref-section-title">{t("界面与动效")}</div>
                  <div className="pref-card">
                    <div className="pref-row">
                      <div className="pref-text">
                        <div className="pref-title">{t("界面密度")}</div>
                        <div className="pref-desc">
                          {t("紧凑模式缩小间距，同屏显示更多内容")}
                        </div>
                      </div>
                      <div className="seg pref-seg" role="group" aria-label={t("界面密度")}>
                        <button
                          className={appearance.density === "standard" ? "active" : ""}
                          onClick={() => appearance.setDensity("standard")}
                        >
                          {t("标准")}
                        </button>
                        <button
                          className={appearance.density === "compact" ? "active" : ""}
                          onClick={() => appearance.setDensity("compact")}
                        >
                          {t("紧凑")}
                        </button>
                      </div>
                    </div>
                    <div className="pref-row">
                      <div className="pref-text">
                        <div className="pref-title">{t("动态效果")}</div>
                        <div className="pref-desc">
                          {t("减弱界面过渡与动画，降低干扰")}
                        </div>
                      </div>
                      <div className="seg pref-seg" role="group" aria-label={t("动态效果")}>
                        <button
                          className={appearance.motion === "standard" ? "active" : ""}
                          onClick={() => appearance.setMotion("standard")}
                        >
                          {t("标准")}
                        </button>
                        <button
                          className={appearance.motion === "reduced" ? "active" : ""}
                          onClick={() => appearance.setMotion("reduced")}
                        >
                          {t("减弱")}
                        </button>
                      </div>
                    </div>
                  </div>
                </section>

                <div className="pref-reset-row">
                  <button className="btn btn-ghost btn-sm" onClick={appearance.reset}>
                    {t("恢复默认外观")}
                  </button>
                  <span className="pref-reset-hint">
                    {t("系统颜色 · 蓝紫 · 标准密度 · 标准动效 · 纯黑关闭")}
                  </span>
                </div>
              </>
            )}

            {page === "performance" && (
              <div className="perf-pane">
                <section className="pref-section">
                  <div className="pref-section-title">{t("全量渲染")}</div>
                  <div className="pref-section-desc">
                    {t(
                      "导入后立即在后台预热全部缩略图；页数不超过上限时，一次性渲染全部列表行 / 网格卡片，滚动到任意位置都直接显示、无需等待。超过上限自动改为虚拟滚动（只渲染可见区域），避免超长列表卡顿，缩略图仍会全部预热。",
                    )}
                  </div>
                  <div className="pref-card">
                    <div className="pref-row perf-row">
                      <div className="pref-text">
                        <div className="pref-title">{t("全量渲染上限")}</div>
                        <div className="pref-desc">
                          {t(
                            "当前任务页数 ≤ 上限时全量渲染；默认 300 页，可自定义选择。",
                          )}
                        </div>
                      </div>
                      <div
                        className="seg pref-seg perf-seg"
                        role="group"
                        aria-label={t("全量渲染上限")}
                      >
                        {RENDER_LIMIT_OPTIONS.map((o) => (
                          <button
                            key={o.value}
                            className={renderLimit === o.value ? "active" : ""}
                            onClick={() => onRenderLimitChange(o.value)}
                            aria-pressed={renderLimit === o.value}
                          >
                            {t(o.label as TKey)}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="perf-status">
                    {renderLimit === 0 ? (
                      <Trans
                        i18nKey="当前：<b>不限</b>，始终一次性渲染全部页面（超长列表首次渲染可能变慢）"
                        components={{ b: <b /> }}
                      />
                    ) : (
                      <Trans
                        i18nKey="当前：≤ <b>{{n}}</b> 页全量渲染，超过自动回退虚拟滚动"
                        values={{ n: renderLimit }}
                        components={{ b: <b /> }}
                      />
                    )}
                  </div>
                </section>
              </div>
            )}

            {page === "cache" && (
              <div className="cache-pane">
                {/* 后续其他缓存 / 存储相关设置可继续加入本页 */}
                <section className="pref-section">
                  <div className="pref-section-title">{t("缩略图缓存")}</div>
                  <div className="pref-section-desc">
                    {t(
                      "列表与网格的缩略图保存在本地缓存目录（长边 512px 的 JPEG），用于加速滚动加载；超出上限后自动清理最久未使用的文件。大图查看与打包始终使用原图，清理缓存不影响任何图片与任务。",
                    )}
                  </div>
                  <div className="pref-card">
                    {cacheState.status === "loading" && (
                      <div className="pref-row">
                        <span className="pref-label">{t("正在读取缓存信息…")}</span>
                      </div>
                    )}
                    {cacheState.status === "error" && (
                      <>
                        <div className="pref-row">
                          <span className="pref-label">{t("读取缓存信息失败")}</span>
                          <span className="pref-value cache-error">{cacheState.message}</span>
                        </div>
                        <div className="pref-row">
                          <span className="pref-label">{t("重试")}</span>
                          <button
                            className="link-btn"
                            onClick={() => void loadCacheStats()}
                          >
                            {t("重新读取")}
                          </button>
                        </div>
                      </>
                    )}
                    {cacheState.status === "ready" && (
                      <>
                        <div className="pref-row">
                          <span className="pref-label">{t("当前占用")}</span>
                          <span className="pref-value mono">
                            {formatBytes(cacheState.stats.bytes)}
                          </span>
                        </div>
                        <div className="pref-row">
                          <span className="pref-label">{t("缩略图数量")}</span>
                          <span className="pref-value mono">
                            {t("{{n}} 张", { n: cacheState.stats.files })}
                          </span>
                        </div>
                        <div className="pref-row">
                          <span className="pref-label">{t("自动清理上限")}</span>
                          <span className="pref-value mono">
                            {formatBytes(cacheState.stats.limitBytes)}
                          </span>
                        </div>
                        <div className="pref-row">
                          <span className="pref-label">{t("缓存位置")}</span>
                          <span className="pref-value cache-path" title={cacheState.stats.dir}>
                            {cacheState.stats.dir}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                  <div className="cache-actions">
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => void handleClearCache()}
                      disabled={
                        clearingCache ||
                        cacheState.status !== "ready" ||
                        cacheState.stats.files === 0
                      }
                    >
                      {clearingCache ? t("正在清理…") : t("清理缩略图缓存")}
                    </button>
                    {cacheNote && (
                      <span className={`cache-note ${cacheNote.kind}`}>{cacheNote.text}</span>
                    )}
                  </div>
                </section>
              </div>
            )}

            {page === "more" && (
              <div className="perf-pane">
                <section className="pref-section">
                  <div className="pref-section-title">{t("分话视图")}</div>
                  <div className="pref-section-desc">
                    {t(
                      "双击分话视图中的缩略图打开大图后，←/→ 翻页的范围。「整本页序」与网格/列表一致；「仅当前组内」只在本话或未分组内翻页。",
                    )}
                  </div>
                  <div className="pref-card">
                    <div className="pref-row">
                      <div className="pref-text">
                        <div className="pref-title">{t("分话视图大图翻页范围")}</div>
                        <div className="pref-desc">
                          {t(
                            "整本页序：按整本书从第一页翻到最后一页；仅当前组内：翻到本话或未分组边界即停止。",
                          )}
                        </div>
                      </div>
                      <div
                        className="seg pref-seg"
                        role="group"
                        aria-label={t("分话视图大图翻页范围")}
                      >
                        <button
                          type="button"
                          className={chapterViewerScope === "book" ? "active" : ""}
                          onClick={() => onChapterViewerScopeChange("book")}
                          aria-pressed={chapterViewerScope === "book"}
                        >
                          {t("整本页序")}
                        </button>
                        <button
                          type="button"
                          className={chapterViewerScope === "group" ? "active" : ""}
                          onClick={() => onChapterViewerScopeChange("group")}
                          aria-pressed={chapterViewerScope === "group"}
                        >
                          {t("仅当前组内")}
                        </button>
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {page === "about" && (
              <div className="about-pane">
                <div className="about-hero">
                  <img
                    className="about-logo"
                    src={appLogo}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                  />
                  <div className="about-name">
                    KomaBind <span className="about-ver">v{version}</span>
                  </div>
                  <div className="about-desc">
                    {t("散页图片 → CBZ 漫画包 · 本地处理，不上传、免注册")}
                  </div>
                </div>

                <div className="pref-card">
                  <div className="pref-row">
                    <span className="pref-label">{t("版本")}</span>
                    <span className="pref-value mono">v{version}</span>
                  </div>
                  <div className="pref-row">
                    <span className="pref-label">{t("开源协议")}</span>
                    <span className="pref-value">MIT License</span>
                  </div>
                  <div className="pref-row">
                    <span className="pref-label">{t("项目仓库")}</span>
                    <button
                      className="link-btn"
                      onClick={onOpenRepo}
                      title={t("在浏览器打开 GitHub 仓库")}
                    >
                      {t("GitHub 仓库 ↗")}
                    </button>
                  </div>
                  <div className="pref-row">
                    <span className="pref-label">{t("技术栈")}</span>
                    <span className="pref-value">Tauri 2 · Rust · React · TypeScript</span>
                  </div>
                  <div className="pref-row">
                    <span className="pref-label">{t("隐私")}</span>
                    <span className="pref-value">{t("完全本地处理，图片不会上传")}</span>
                  </div>
                  <div className="pref-row">
                    <span className="pref-label">{t("版本更新")}</span>
                    <button
                      className="link-btn"
                      onClick={() => {
                        setPage("update");
                        onCheckUpdate();
                      }}
                    >
                      {t("检查是否有新版本 ↗")}
                    </button>
                  </div>
                </div>

                <div className="about-statements">
                  <section className="about-statement-col">
                    <h3 className="about-statement-title">
                      {t("本地处理，尊重版权")}
                    </h3>
                    <p className="about-statement-body">
                      {t(
                        "用户需确保输入素材拥有合法处理、修改、导出和发布权限。KomaBind 只在本机整理并打包已有图片，不提供素材、下载源或破解功能，也不会改变原素材版权归属；不得用于规避版权保护、传播违法内容或侵犯他人权益。",
                      )}
                    </p>
                    <p className="about-statement-body">
                      {t(
                        "打包、裁剪、重命名与覆盖导出可能改动或替换文件，请自行备份原图。本软件按 MIT 许可「按现状」提供，不附带任何担保；本页面不构成法律意见。",
                      )}
                    </p>
                    <button
                      className="link-btn about-statement-link"
                      onClick={onOpenDisclaimer}
                      title={t("在浏览器打开完整免责声明")}
                    >
                      {t("查看完整免责声明 ↗")}
                    </button>
                  </section>

                  <section className="about-statement-col">
                    <h3 className="about-statement-title">
                      {t("第三方软件声明")}
                    </h3>
                    <p className="about-statement-body">
                      {t("感谢支持 KomaBind 的开源项目及其贡献者。")}
                    </p>
                    <div className="about-license-groups">
                      {THIRD_PARTY_GROUPS.map((g) => (
                        <details key={g.label} className="about-license-group">
                          <summary>
                            <span className="about-group-arrow">
                              <ChevronDownIcon size={12} />
                            </span>
                            <span>{t(g.label)}</span>
                          </summary>
                          <div className="about-license-detail">{g.detail}</div>
                        </details>
                      ))}
                    </div>
                    <p className="about-statement-body about-statement-foot">
                      {t(
                        "各项版权归其作者所有。完整声明及附加许可见随包 THIRD-PARTY-LICENSES.md 和各组件的许可证文件。",
                      )}
                    </p>
                  </section>
                </div>

                <div className="about-copy">
                  {t("© 2026 KomaBind · 更新记录见")}{" "}
                  <button className="link-btn" onClick={onOpenReleases}>
                    Releases
                  </button>
                </div>
              </div>
            )}

            {page === "update" && (
              <div className="update-pane">
                <img
                  className="about-logo"
                  src={appLogo}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                />
                <div className="update-hero-title">
                  {t("当前版本 v{{version}}", { version })}
                </div>
                <div className="update-hero-desc">
                  {t(
                    "更新包先在应用内下载并校验签名，不会自动退出；下载完成后由你决定何时「重启并安装」，重启前会自动保存当前任务。",
                  )}
                </div>
                <button
                  className="btn btn-primary"
                  onClick={onCheckUpdate}
                  disabled={
                    updateState.status === "checking" ||
                    isUpdateInProgressStatus(updateState.status)
                  }
                >
                  {updateState.status === "checking"
                    ? t("正在检查…")
                    : t("检查更新")}
                </button>

                {updateState.status === "uptodate" && (
                  <div className="update-status ok">
                    <div className="update-status-title">
                      {t("✓ 当前已是最新版本")}
                    </div>
                    <div className="update-status-sub">
                      {t("已是最新发布版本，无需更新。")}
                    </div>
                  </div>
                )}

                {updateState.status === "available" && (
                  <div className="update-status new">
                    <div className="update-status-title">
                      {t("发现新版本 v{{version}}", {
                        version: updateState.info.version,
                      })}
                    </div>
                    {updateState.info.date && (
                      <div className="update-status-sub">
                        {t("发布于 {{date}}", {
                          date: new Date(updateState.info.date).toLocaleDateString(locale),
                        })}
                      </div>
                    )}
                    {updateState.info.body && (
                      <div className="update-notes">{updateState.info.body}</div>
                    )}
                    <div className="update-status-sub">
                      {t(
                        "先下载并校验更新包，不会自动退出；下载完成后可继续处理任务，由你决定何时重启安装。",
                      )}
                    </div>
                    <div className="update-actions">
                      <button className="btn btn-primary btn-sm" onClick={onDownloadUpdate}>
                        {t("下载更新")}
                      </button>
                      <button className="link-btn" onClick={onOpenReleases}>
                        {t("前往 Releases 查看 ↗")}
                      </button>
                    </div>
                  </div>
                )}

                {updateState.status === "downloading" && (
                  <div className="update-status new">
                    <div className="update-status-title">
                      {t("正在下载 v{{version}}…", {
                        version: updateState.info.version,
                      })}
                    </div>
                    <div
                      className="update-progress"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={
                        downloadPercent(
                          updateState.downloaded,
                          updateState.total,
                        ) ?? undefined
                      }
                    >
                      <span
                        style={{
                          width: `${
                            downloadPercent(
                              updateState.downloaded,
                              updateState.total,
                            ) ?? 0
                          }%`,
                        }}
                      />
                    </div>
                    <div className="update-status-sub">
                      {formatDownloadProgress(
                        updateState.downloaded,
                        updateState.total,
                      )}
                    </div>
                    <div className="update-status-sub">
                      {t(
                        "更新包正在后台下载并校验，期间可继续处理任务；完成后不会自动退出，由你决定何时重启安装。",
                      )}
                    </div>
                  </div>
                )}

                {updateState.status === "downloaded" && (
                  <div className="update-status new">
                    <div className="update-status-title">
                      {t("✓ 更新包已下载并校验完成")}
                    </div>
                    <div className="update-status-sub">
                      {taskCount > 0
                        ? t(
                            "可继续处理任务；点击「重启并安装」前会自动保存当前 {{n}} 个任务，重启后自动恢复。",
                            { n: taskCount },
                          )
                        : t(
                            "可继续处理任务；点击「重启并安装」后应用会自动重启，当前任务会自动保存并在重启后恢复。",
                          )}
                    </div>
                    <div className="update-actions">
                      <button className="btn btn-primary btn-sm" onClick={onInstallUpdate}>
                        {t("重启并安装")}
                      </button>
                      <button className="link-btn" onClick={onOpenReleases}>
                        {t("前往 Releases 查看 ↗")}
                      </button>
                    </div>
                  </div>
                )}

                {updateState.status === "installing" && (
                  <div className="update-status new">
                    <div className="update-status-title">
                      {t("正在安装更新并重启…")}
                    </div>
                    <div className="update-status-sub">
                      {t(
                        "当前任务已自动保存，重启完成后会自动恢复；请勿关闭应用或强制退出。",
                      )}
                    </div>
                  </div>
                )}

                {updateState.status === "ready" && (
                  <div className="update-status ok">
                    <div className="update-status-title">
                      {t("✓ 更新已安装，重启后生效")}
                    </div>
                    <div className="update-status-sub">
                      {t(
                        "v{{version}} 已替换当前版本，当前运行的仍是旧版本。重启前会先保存当前任务，重启后自动恢复。",
                        { version: updateState.info.version },
                      )}
                    </div>
                    <div className="update-actions">
                      <button className="btn btn-primary btn-sm" onClick={onRelaunch}>
                        {t("立即重启")}
                      </button>
                      {taskCount > 0 && (
                        <span className="update-status-sub">
                          {t("重启前会自动保存 {{n}} 个任务", { n: taskCount })}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {updateState.status === "error" && (
                  <div className="update-status error">
                    <div className="update-status-title">
                      {updateState.info
                        ? (updateState.stage ?? "download") === "relaunch"
                          ? t("更新已安装，但自动重启失败")
                          : (updateState.stage ?? "download") === "install"
                            ? t("更新安装失败")
                            : t("更新下载失败")
                        : t("检查失败")}
                    </div>
                    <div className="update-status-sub">{updateState.message}</div>
                    <div className="update-actions">
                      {updateState.info && (
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={
                            (updateState.stage ?? "download") === "relaunch"
                              ? onRelaunch
                              : (updateState.stage ?? "download") === "install"
                                ? onInstallUpdate
                                : onDownloadUpdate
                          }
                        >
                          {(updateState.stage ?? "download") === "relaunch"
                            ? t("重试重启")
                            : (updateState.stage ?? "download") === "install"
                              ? t("重试安装")
                              : t("重试下载")}
                        </button>
                      )}
                      <button className="link-btn" onClick={onOpenReleases}>
                        {t("打开发布页手动下载 ↗")}
                      </button>
                    </div>
                  </div>
                )}

                <div className="update-privacy">
                  {t(
                    "启动时及点击「检查更新」时会访问 GitHub Releases 读取版本信息；下载的更新包由内置公钥校验签名后才安装，图片始终只在本地处理。",
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
