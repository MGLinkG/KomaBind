import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { clearThumbCache, thumbCacheStats, type ThumbCacheStats } from "@/lib/api";
import { ACCENTS, type AppearanceState, type ThemeMode } from "@/lib/appearance";
import { invalidateThumbnails } from "@/lib/thumbnails";
import { RENDER_LIMIT_OPTIONS } from "@/lib/renderLimit";
import { checkLatestRelease, type ReleaseInfo } from "@/lib/updates";
import {
  CacheIcon,
  GearIcon,
  InfoIcon,
  LayersIcon,
  PaletteIcon,
  RefreshIcon,
} from "./Icons";
import Switch from "./Switch";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  appearance: AppearanceState;
  /** 全量渲染上限（页，0 = 不限） */
  renderLimit: number;
  onRenderLimitChange: (limit: number) => void;
  /** 打开 GitHub Releases 网页（备用入口）。 */
  onOpenReleases: () => void;
  /** 在系统浏览器打开指定 URL（用于下载新版）。 */
  onOpenUrl: (url: string) => void;
  onOpenRepo: () => void;
}

type UpdateState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "uptodate"; latest: string }
  | { status: "available"; release: ReleaseInfo }
  | { status: "error"; message: string };

type SettingsPage = "appearance" | "performance" | "cache" | "about" | "update";

const NAV_ITEMS: { id: SettingsPage; label: string; Icon: typeof PaletteIcon }[] = [
  { id: "appearance", label: "外观", Icon: PaletteIcon },
  { id: "performance", label: "性能", Icon: LayersIcon },
  { id: "cache", label: "缓存", Icon: CacheIcon },
  { id: "about", label: "关于", Icon: InfoIcon },
  { id: "update", label: "更新", Icon: RefreshIcon },
];

const PAGE_TITLE: Record<SettingsPage, string> = {
  appearance: "外观",
  performance: "性能",
  cache: "缓存",
  about: "关于 KomaBind",
  update: "更新",
};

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

const THEME_OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
  { value: "system", label: "跟随系统" },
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
  onClose,
  appearance,
  renderLimit,
  onRenderLimitChange,
  onOpenReleases,
  onOpenUrl,
  onOpenRepo,
}: SettingsModalProps) {
  const [page, setPage] = useState<SettingsPage>("appearance");
  const [version, setVersion] = useState("0.1.1");
  const [updateState, setUpdateState] = useState<UpdateState>({ status: "idle" });
  const [cacheState, setCacheState] = useState<CacheState>({ status: "loading" });
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheNote, setCacheNote] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null,
  );
  const closeRef = useRef<HTMLButtonElement>(null);
  // 用 ref 持有 onClose，避免父组件重渲染导致的 effect 重跑把页面重置回「外观」
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // 每次打开回到「外观」页并清空上次检测结果；Esc 关闭；聚焦关闭按钮
  useEffect(() => {
    if (!open) return;
    setPage("appearance");
    setUpdateState({ status: "idle" });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // 从 Tauri 读取应用版本，非 Tauri 环境回退默认值
  useEffect(() => {
    if (!open) return;
    getVersion()
      .then((v) => {
        if (v) setVersion(v);
      })
      .catch(() => {});
  }, [open]);

  const runCheck = useCallback(async () => {
    setUpdateState({ status: "checking" });
    const result = await checkLatestRelease(version);
    if (result.state === "up-to-date") {
      setUpdateState({ status: "uptodate", latest: result.latest });
    } else if (result.state === "available") {
      setUpdateState({ status: "available", release: result.release });
    } else {
      setUpdateState({ status: "error", message: result.message });
    }
  }, [version]);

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
      setCacheNote({ kind: "ok", text: `已清理 ${formatBytes(freed)}` });
      await loadCacheStats();
    } catch (e) {
      setCacheNote({ kind: "err", text: `清理失败：${String(e)}` });
    } finally {
      setClearingCache(false);
    }
  }, [clearingCache, loadCacheStats]);

  if (!open) return null;

  const accentLabel =
    ACCENTS.find((a) => a.id === appearance.accent)?.label ?? ACCENTS[0].label;
  const isDark = appearance.resolved === "dark";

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
            设置
          </div>
          <nav className="settings-nav-list" aria-label="设置分类">
            {NAV_ITEMS.map(({ id, label, Icon }) => (
              <button
                key={id}
                className={`settings-nav-item ${page === id ? "active" : ""}`}
                onClick={() => setPage(id)}
                aria-current={page === id ? "page" : undefined}
              >
                <Icon size={15} />
                {label}
              </button>
            ))}
          </nav>
          <div className="settings-nav-foot">KomaBind v{version}</div>
        </aside>

        {/* 右侧内容区 */}
        <section className="settings-pane">
          <header className="settings-pane-head">
            <div className="settings-pane-title">{PAGE_TITLE[page]}</div>
            <button
              ref={closeRef}
              className="btn btn-icon btn-ghost"
              onClick={onClose}
              title="关闭（Esc）"
              aria-label="关闭"
            >
              ✕
            </button>
          </header>

          <div className="settings-pane-body">
            {page === "appearance" && (
              <>
                {/* 颜色主题 */}
                <section className="pref-section">
                  <div className="pref-section-title">颜色主题</div>
                  <div className="pref-section-desc">
                    选择界面明暗风格；「跟随系统」会随操作系统外观自动切换。
                  </div>
                  <div className="theme-previews" role="radiogroup" aria-label="颜色主题">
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
                            {o.label}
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
                      title="纯黑深色"
                      desc={
                        isDark
                          ? "背景纯黑、去掉蓝紫光晕，适合 OLED 屏幕；强调色保持不变。"
                          : "仅在实际为深色主题时生效；当前为浅色，切换到深色或系统深色后自动启用。"
                      }
                    />
                  </div>
                </section>

                {/* 强调色 */}
                <section className="pref-section">
                  <div className="pref-section-title">强调色</div>
                  <div className="pref-section-desc">
                    用于按钮、选中态与悬浮入口的主色调。
                  </div>
                  <div className="accent-row" role="radiogroup" aria-label="强调色">
                    {ACCENTS.map((a) => {
                      const active = appearance.accent === a.id;
                      return (
                        <button
                          key={a.id}
                          role="radio"
                          aria-checked={active}
                          aria-label={a.label}
                          title={a.label}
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
                    <span className="accent-current">当前：{accentLabel}</span>
                  </div>
                </section>

                {/* 界面与动效 */}
                <section className="pref-section">
                  <div className="pref-section-title">界面与动效</div>
                  <div className="pref-card">
                    <div className="pref-row">
                      <div className="pref-text">
                        <div className="pref-title">界面密度</div>
                        <div className="pref-desc">紧凑模式缩小间距，同屏显示更多内容</div>
                      </div>
                      <div className="seg pref-seg" role="group" aria-label="界面密度">
                        <button
                          className={appearance.density === "standard" ? "active" : ""}
                          onClick={() => appearance.setDensity("standard")}
                        >
                          标准
                        </button>
                        <button
                          className={appearance.density === "compact" ? "active" : ""}
                          onClick={() => appearance.setDensity("compact")}
                        >
                          紧凑
                        </button>
                      </div>
                    </div>
                    <div className="pref-row">
                      <div className="pref-text">
                        <div className="pref-title">动态效果</div>
                        <div className="pref-desc">减弱界面过渡与动画，降低干扰</div>
                      </div>
                      <div className="seg pref-seg" role="group" aria-label="动态效果">
                        <button
                          className={appearance.motion === "standard" ? "active" : ""}
                          onClick={() => appearance.setMotion("standard")}
                        >
                          标准
                        </button>
                        <button
                          className={appearance.motion === "reduced" ? "active" : ""}
                          onClick={() => appearance.setMotion("reduced")}
                        >
                          减弱
                        </button>
                      </div>
                    </div>
                  </div>
                </section>

                <div className="pref-reset-row">
                  <button className="btn btn-ghost btn-sm" onClick={appearance.reset}>
                    恢复默认外观
                  </button>
                  <span className="pref-reset-hint">
                    系统颜色 · 蓝紫 · 标准密度 · 标准动效 · 纯黑关闭
                  </span>
                </div>
              </>
            )}

            {page === "performance" && (
              <div className="perf-pane">
                <section className="pref-section">
                  <div className="pref-section-title">全量渲染</div>
                  <div className="pref-section-desc">
                    导入后立即在后台预热全部缩略图；页数不超过上限时，一次性渲染全部列表行 / 网格卡片，
                    滚动到任意位置都直接显示、无需等待。超过上限自动改为虚拟滚动（只渲染可见区域），
                    避免超长列表卡顿，缩略图仍会全部预热。
                  </div>
                  <div className="pref-card">
                    <div className="pref-row perf-row">
                      <div className="pref-text">
                        <div className="pref-title">全量渲染上限</div>
                        <div className="pref-desc">
                          当前任务页数 ≤ 上限时全量渲染；默认 300 页，可自定义选择。
                        </div>
                      </div>
                      <div
                        className="seg pref-seg perf-seg"
                        role="group"
                        aria-label="全量渲染上限"
                      >
                        {RENDER_LIMIT_OPTIONS.map((o) => (
                          <button
                            key={o.value}
                            className={renderLimit === o.value ? "active" : ""}
                            onClick={() => onRenderLimitChange(o.value)}
                            aria-pressed={renderLimit === o.value}
                          >
                            {o.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="perf-status">
                    {renderLimit === 0 ? (
                      <>
                        当前：<b>不限</b>，始终一次性渲染全部页面（超长列表首次渲染可能变慢）
                      </>
                    ) : (
                      <>
                        当前：≤ <b>{renderLimit}</b> 页全量渲染，超过自动回退虚拟滚动
                      </>
                    )}
                  </div>
                </section>
              </div>
            )}

            {page === "cache" && (
              <div className="cache-pane">
                {/* 后续其他缓存 / 存储相关设置可继续加入本页 */}
                <section className="pref-section">
                  <div className="pref-section-title">缩略图缓存</div>
                  <div className="pref-section-desc">
                    列表与网格的缩略图保存在本地缓存目录（长边 512px 的 JPEG），用于加速滚动加载；
                    超出上限后自动清理最久未使用的文件。大图查看与打包始终使用原图，清理缓存不影响任何图片与任务。
                  </div>
                  <div className="pref-card">
                    {cacheState.status === "loading" && (
                      <div className="pref-row">
                        <span className="pref-label">正在读取缓存信息…</span>
                      </div>
                    )}
                    {cacheState.status === "error" && (
                      <>
                        <div className="pref-row">
                          <span className="pref-label">读取缓存信息失败</span>
                          <span className="pref-value cache-error">{cacheState.message}</span>
                        </div>
                        <div className="pref-row">
                          <span className="pref-label">重试</span>
                          <button
                            className="link-btn"
                            onClick={() => void loadCacheStats()}
                          >
                            重新读取
                          </button>
                        </div>
                      </>
                    )}
                    {cacheState.status === "ready" && (
                      <>
                        <div className="pref-row">
                          <span className="pref-label">当前占用</span>
                          <span className="pref-value mono">
                            {formatBytes(cacheState.stats.bytes)}
                          </span>
                        </div>
                        <div className="pref-row">
                          <span className="pref-label">缩略图数量</span>
                          <span className="pref-value mono">{cacheState.stats.files} 张</span>
                        </div>
                        <div className="pref-row">
                          <span className="pref-label">自动清理上限</span>
                          <span className="pref-value mono">
                            {formatBytes(cacheState.stats.limitBytes)}
                          </span>
                        </div>
                        <div className="pref-row">
                          <span className="pref-label">缓存位置</span>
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
                      {clearingCache ? "正在清理…" : "清理缩略图缓存"}
                    </button>
                    {cacheNote && (
                      <span className={`cache-note ${cacheNote.kind}`}>{cacheNote.text}</span>
                    )}
                  </div>
                </section>
              </div>
            )}

            {page === "about" && (
              <div className="about-pane">
                <div className="about-hero">
                  <div className="about-logo" aria-hidden="true">
                    ▦
                  </div>
                  <div className="about-name">
                    KomaBind <span className="about-ver">v{version}</span>
                  </div>
                  <div className="about-desc">
                    散页图片 → CBZ 漫画包 · 本地处理，不上传、免注册
                  </div>
                </div>

                <div className="pref-card">
                  <div className="pref-row">
                    <span className="pref-label">版本</span>
                    <span className="pref-value mono">v{version}</span>
                  </div>
                  <div className="pref-row">
                    <span className="pref-label">开源协议</span>
                    <span className="pref-value">MIT License</span>
                  </div>
                  <div className="pref-row">
                    <span className="pref-label">项目仓库</span>
                    <button className="link-btn" onClick={onOpenRepo} title="在浏览器打开 GitHub 仓库">
                      GitHub 仓库 ↗
                    </button>
                  </div>
                  <div className="pref-row">
                    <span className="pref-label">技术栈</span>
                    <span className="pref-value">Tauri 2 · Rust · React · TypeScript</span>
                  </div>
                  <div className="pref-row">
                    <span className="pref-label">隐私</span>
                    <span className="pref-value">完全本地处理，图片不会上传</span>
                  </div>
                  <div className="pref-row">
                    <span className="pref-label">版本更新</span>
                    <button
                      className="link-btn"
                      onClick={() => {
                        setPage("update");
                        void runCheck();
                      }}
                    >
                      检查是否有新版本 ↗
                    </button>
                  </div>
                </div>

                <div className="about-copy">
                  © 2026 KomaBind · 更新记录见{" "}
                  <button className="link-btn" onClick={onOpenReleases}>
                    Releases
                  </button>
                </div>
              </div>
            )}

            {page === "update" && (
              <div className="update-pane">
                <div className="about-logo" aria-hidden="true">
                  ▦
                </div>
                <div className="update-hero-title">当前版本 v{version}</div>
                <div className="update-hero-desc">
                  点击下方按钮向 GitHub 查询最新 Release；发现新版本时可直接前往下载。
                </div>
                <button
                  className="btn btn-primary"
                  onClick={() => void runCheck()}
                  disabled={updateState.status === "checking"}
                >
                  {updateState.status === "checking" ? "正在检查…" : "检查更新"}
                </button>

                {updateState.status === "uptodate" && (
                  <div className="update-status ok">
                    <div className="update-status-title">✓ 当前已是最新版本</div>
                    <div className="update-status-sub">
                      最新公开版本为 v{updateState.latest}
                    </div>
                  </div>
                )}

                {updateState.status === "available" && (
                  <div className="update-status new">
                    <div className="update-status-title">
                      发现新版本 v{updateState.release.version}
                    </div>
                    {updateState.release.publishedAt && (
                      <div className="update-status-sub">
                        发布于 {new Date(updateState.release.publishedAt).toLocaleDateString("zh-CN")}
                      </div>
                    )}
                    {updateState.release.notes && (
                      <div className="update-notes">{updateState.release.notes}</div>
                    )}
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => onOpenUrl(updateState.release.htmlUrl)}
                    >
                      前往下载 ↗
                    </button>
                  </div>
                )}

                {updateState.status === "error" && (
                  <div className="update-status error">
                    <div className="update-status-title">检查失败</div>
                    <div className="update-status-sub">{updateState.message}</div>
                    <button className="link-btn" onClick={onOpenReleases}>
                      打开 Releases 页面 ↗
                    </button>
                  </div>
                )}

                <div className="update-privacy">
                  仅在你点击「检查更新」时请求 GitHub API 查询版本信息；图片始终只在本地处理。
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
