import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { ACCENTS, type AppearanceState, type ThemeMode } from "@/lib/appearance";
import { checkLatestRelease, type ReleaseInfo } from "@/lib/updates";
import { GearIcon, InfoIcon, PaletteIcon, RefreshIcon } from "./Icons";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  appearance: AppearanceState;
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

type SettingsPage = "appearance" | "about" | "update";

const NAV_ITEMS: { id: SettingsPage; label: string; Icon: typeof PaletteIcon }[] = [
  { id: "appearance", label: "外观", Icon: PaletteIcon },
  { id: "about", label: "关于", Icon: InfoIcon },
  { id: "update", label: "更新", Icon: RefreshIcon },
];

const PAGE_TITLE: Record<SettingsPage, string> = {
  appearance: "外观",
  about: "关于 KomaBind",
  update: "更新",
};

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
  onOpenReleases,
  onOpenUrl,
  onOpenRepo,
}: SettingsModalProps) {
  const [page, setPage] = useState<SettingsPage>("appearance");
  const [version, setVersion] = useState("0.1.0");
  const [updateState, setUpdateState] = useState<UpdateState>({ status: "idle" });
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

  if (!open) return null;

  const accentLabel =
    ACCENTS.find((a) => a.id === appearance.accent)?.label ?? ACCENTS[0].label;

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
                  <span className="pref-reset-hint">系统颜色 · 蓝紫 · 标准密度 · 标准动效</span>
                </div>
              </>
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
